import { portfolioData } from '../data/portfolio.js'
import screenSync from './ScreenSync.js'
import { extractReadmeDetails, extractStackFromReadme, humanizeRepoTitle } from '../utils/readmeParser.mjs'

const GITHUB_USERNAME = 'Rutvik995'
const CACHE_KEY = 'rutvik_github_daily_sync_v2'
const ONE_DAY_MS = 24 * 60 * 60 * 1000
const EXCLUDED_REPOS = new Set(['Rutvik995'])

let activeSyncPromise = null

function decodeBase64Utf8(base64Str) {
    const clean = (base64Str || '').replace(/\n/g, '')
    const binary = atob(clean)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
    }
    return new TextDecoder().decode(bytes)
}

async function fetchRawReadme(repo) {
    const branches = Array.from(new Set([repo.default_branch, 'main', 'master'].filter(Boolean)))
    for (const branch of branches) {
        try {
            const res = await fetch(`https://raw.githubusercontent.com/${GITHUB_USERNAME}/${repo.name}/${branch}/README.md`)
            if (res.ok) {
                return await res.text()
            }
        } catch {
            // Try next branch / fallback
        }
    }
    try {
        const res = await fetch(`https://api.github.com/repos/${GITHUB_USERNAME}/${repo.name}/readme`, {
            headers: { Accept: 'application/vnd.github+json' }
        })
        if (res.ok) {
            const data = await res.json()
            if (data?.content) {
                return decodeBase64Utf8(data.content)
            }
        }
    } catch {
        // Ignore fallback failure
    }
    return ''
}

function buildLiveFallbackProject(repo) {
    const shortName = humanizeRepoTitle(repo.name)
    const tabName = repo.language === 'Kotlin'
        ? 'MainActivity.kt'
        : repo.language === 'JavaScript'
            ? 'index.js'
            : 'app.py'

    const stack = Array.isArray(repo.stack) && repo.stack.length > 0
        ? repo.stack
        : extractStackFromReadme('', repo.language, repo.topics)

    const description =
        repo.readmeDescription ||
        repo.description ||
        `Public ${repo.language || 'software'} repository on GitHub.`

    const aiSummary = repo.aiSummary || description

    return {
        id: (repo.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        repoName: repo.name,
        shortTitle: shortName.length > 20 ? `${shortName.slice(0, 18).trim()}…` : shortName,
        title: repo.readmeTitle || shortName,
        tabName,
        description,
        aiSummary,
        stack: stack.slice(0, 6),
        githubUrl: repo.html_url,
        liveUrl: repo.homepage && repo.homepage.trim() ? repo.homepage.trim() : repo.html_url,
        monitorSnippet: `# ${repo.readmeTitle || repo.name} (Synced Public GitHub Repo)\n# ${repo.html_url}\nprint("Loaded ${repo.name}")`
    }
}

async function enrichNewRepos(liveRepos, existingStatic) {
    const targets = liveRepos.filter(
        (r) => r && !r.private && !EXCLUDED_REPOS.has(r.name) && (r.size || 0) > 0 && !existingStatic.has(r.name) && !r.aiSummary
    )
    if (targets.length === 0) return false

    await Promise.all(
        targets.map(async (repo) => {
            const md = await fetchRawReadme(repo)
            if (!md) return
            const fallbackTitle = humanizeRepoTitle(repo.name)
            const details = extractReadmeDetails(md, fallbackTitle)
            repo.readmeTitle = details.title
            repo.readmeDescription = details.description
            repo.aiSummary = details.aiSummary
            repo.stack = extractStackFromReadme(md, repo.language, repo.topics)
        })
    )
    return true
}

function applyPublicRepoList(liveRepos) {
    if (!Array.isArray(liveRepos)) return false

    const validPublic = liveRepos.filter(
        (r) => r && !r.private && !EXCLUDED_REPOS.has(r.name) && (r.size || 0) > 0
    )

    const existingByRepo = new Map()
    ;(portfolioData.projects || []).forEach((p) => {
        const key = p.repoName || (p.githubUrl ? p.githubUrl.split('/').pop() : p.id)
        if (key) existingByRepo.set(key, p)
    })

    const liveNameSet = new Set(validPublic.map((r) => r.name))
    const nextProjects = []

    ;(portfolioData.projects || []).forEach((p) => {
        const key = p.repoName || (p.githubUrl ? p.githubUrl.split('/').pop() : '')
        if (liveNameSet.has(key)) {
            const liveMeta = validPublic.find((r) => r.name === key)
            if (!p.monitorSnippet?.includes('Synced Public GitHub Repo') || !liveMeta?.aiSummary) {
                nextProjects.push({
                    ...p,
                    githubUrl: liveMeta?.html_url || p.githubUrl,
                    liveUrl: liveMeta?.homepage && liveMeta.homepage.trim() ? liveMeta.homepage.trim() : (liveMeta?.html_url || p.liveUrl)
                })
            } else {
                nextProjects.push(buildLiveFallbackProject(liveMeta))
            }
        }
    })

    validPublic.forEach((repo) => {
        if (!existingByRepo.has(repo.name)) {
            nextProjects.push(buildLiveFallbackProject(repo))
        }
    })

    const prevSig = JSON.stringify((portfolioData.projects || []).map((p) => [p.repoName || p.id, p.aiSummary || p.description]))
    const nextSig = JSON.stringify(nextProjects.map((p) => [p.repoName || p.id, p.aiSummary || p.description]))

    if (prevSig !== nextSig) {
        portfolioData.projects = nextProjects
        screenSync.emit('projects:updated', portfolioData.projects)
        return true
    }
    return false
}

/**
 * Reconciles portfolioData.projects against live public GitHub repos at most once every 24 hours
 * per browser, and enriches newly discovered repos with README knowledge for Rutvik AI.
 */
export function syncPublicReposDaily() {
    if (activeSyncPromise) return activeSyncPromise

    activeSyncPromise = (async () => {
        const existingStatic = new Map()
        ;(portfolioData.projects || []).forEach((p) => {
            if (p.repoName && p.aiSummary) existingStatic.set(p.repoName, p)
        })

        try {
            const rawCache = localStorage.getItem(CACHE_KEY)
            if (rawCache) {
                const parsed = JSON.parse(rawCache)
                if (parsed && Array.isArray(parsed.repos) && Date.now() - parsed.syncedAt < ONE_DAY_MS) {
                    applyPublicRepoList(parsed.repos)
                    const didEnrich = await enrichNewRepos(parsed.repos, existingStatic)
                    if (didEnrich) {
                        try {
                            localStorage.setItem(CACHE_KEY, JSON.stringify({ syncedAt: parsed.syncedAt, repos: parsed.repos }))
                        } catch {
                            // Ignore quota errors
                        }
                        applyPublicRepoList(parsed.repos)
                    }
                    return
                }
            }
        } catch {
            // Ignore cache read errors
        }

        try {
            const res = await fetch(`https://api.github.com/users/${GITHUB_USERNAME}/repos?per_page=100&sort=updated`, {
                headers: { Accept: 'application/vnd.github+json' }
            })
            if (!res.ok) return
            const repos = await res.json()
            if (!Array.isArray(repos)) return

            const compact = repos.map((r) => ({
                name: r.name,
                private: r.private,
                size: r.size,
                default_branch: r.default_branch || 'main',
                description: r.description,
                language: r.language,
                topics: r.topics || [],
                html_url: r.html_url,
                homepage: r.homepage
            }))

            await enrichNewRepos(compact, existingStatic)

            try {
                localStorage.setItem(CACHE_KEY, JSON.stringify({ syncedAt: Date.now(), repos: compact }))
            } catch {
                // Ignore quota errors
            }

            applyPublicRepoList(compact)
        } catch {
            // Network offline or rate-limited — keep daily snapshot silently
        }
    })()

    return activeSyncPromise
}

export async function waitForGitHubSync() {
    if (!activeSyncPromise) return
    try {
        await Promise.race([
            activeSyncPromise,
            new Promise((resolve) => setTimeout(resolve, 2500))
        ])
    } catch {
        // Proceed cleanly on timeout or error
    }
}
