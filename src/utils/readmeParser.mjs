export const KNOWN_TECH = [
    'LangGraph', 'LangChain', 'CrewAI', 'PydanticAI', 'DeepAgents', 'FastAPI', 'Flask', 'Django',
    'PostgreSQL', 'MongoDB', 'Redis', 'Docker', 'TensorFlow', 'PyTorch', 'Keras', 'MobileNetV2',
    'Scikit-Learn', 'Pandas', 'NumPy', 'Plotly', 'Dash', 'React', 'Next.js', 'TypeScript',
    'Vite', 'TailwindCSS', 'Three.js', 'WebGL', 'GLSL', 'HTML5', 'CSS3', 'Groq', 'OpenAI',
    'OpenRouter', 'Gemini', 'Express', 'Streamlit', 'Kotlin', 'Android', 'Jetpack Compose',
    'Node.js', 'Power BI', 'DAX', 'Python', 'JavaScript'
]

export function humanizeRepoTitle(name) {
    return (name || '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b3d\b/gi, '3D')
        .replace(/\bai\b/gi, 'AI')
        .replace(/\bml\b/gi, 'ML')
        .replace(/\b\w/g, (c) => c.toUpperCase())
}

function cleanReadmeLine(text) {
    return (text || '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[`*_~]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
}

export function extractStackFromReadme(readmeText, language, topics = []) {
    const stackSet = new Set()
    if (language) stackSet.add(language)
    if (Array.isArray(topics)) {
        topics.forEach((t) => {
            if (t) stackSet.add(t)
        })
    }
    if (readmeText) {
        KNOWN_TECH.forEach((tech) => {
            const escaped = tech.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            if (new RegExp(`\\b${escaped}\\b`, 'i').test(readmeText)) {
                stackSet.add(tech)
            }
        })
    }
    const stack = Array.from(stackSet).slice(0, 6)
    return stack.length > 0 ? stack : ['GitHub']
}

/**
 * Extracts title, UI card description, and detailed AI capability digest from raw README markdown.
 */
export function extractReadmeDetails(markdown, fallbackTitle) {
    if (!markdown) {
        return { title: fallbackTitle, description: '', aiSummary: '' }
    }

    const stripped = markdown.replace(/<!--[\s\S]*?-->/g, '')
    const lines = stripped.split('\n')

    let h1Title = ''
    let inCode = false
    let skipSection = false
    const paragraphs = []
    const bullets = []
    let curPara = []

    const flushPara = () => {
        if (curPara.length > 0) {
            const text = cleanReadmeLine(curPara.join(' '))
            if (text.length > 25 && !/^https?:\/\//i.test(text)) {
                paragraphs.push(text)
            }
            curPara = []
        }
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim()
        if (line.startsWith('```')) {
            flushPara()
            inCode = !inCode
            continue
        }
        if (inCode) continue

        const h1 = line.match(/^#\s+(.+)$/)
        if (h1 && !h1Title) {
            flushPara()
            h1Title = cleanReadmeLine(h1[1]).replace(/^[^\w(]+/, '').trim()
            continue
        }

        const heading = line.match(/^#{1,4}\s+(.+)$/)
        if (heading) {
            flushPara()
            const hText = cleanReadmeLine(heading[1]).toLowerCase()
            skipSection = /\b(install|getting started|prerequisites|setup|license|structure|acknowledg|table of contents|run locally|configuring)\b/.test(hText)
            continue
        }

        if (skipSection) continue

        if (!line) {
            flushPara()
            continue
        }

        if (line.startsWith('![') || line.startsWith('[![') || line.startsWith('---') || line.startsWith('|')) {
            continue
        }

        const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/)
        if (bullet) {
            flushPara()
            const bText = cleanReadmeLine(bullet[1])
            if (bText.length > 18 && bText.length < 220 && bullets.length < 6) {
                bullets.push(bText)
            }
            continue
        }

        curPara.push(line)
    }
    flushPara()

    const overview = paragraphs[0] || ''
    const secondary = paragraphs[1] && paragraphs[1].length > 30 ? paragraphs[1] : ''
    const description = (overview || bullets[0] || '').slice(0, 280)

    const summaryParts = []
    if (overview) summaryParts.push(overview)
    if (secondary && summaryParts.join(' ').length < 360) summaryParts.push(secondary)
    if (bullets.length > 0) {
        summaryParts.push(`Highlights: ${bullets.slice(0, 4).join('; ')}`)
    }
    const aiSummary = summaryParts.join(' ').slice(0, 620)

    return {
        title: h1Title && h1Title.length >= 4 && h1Title.length <= 70 ? h1Title : fallbackTitle,
        description,
        aiSummary: aiSummary || description
    }
}
