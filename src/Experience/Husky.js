import * as THREE from 'three'
import Experience from './Experience.js'

/**
 * High-detail sculpted 3D Siberian Husky resting on the floor dog bed:
 * - Scales proportionally across the cushion beside the bone.
 * - Sleeps curled peacefully by default with visible chest breathing, tail-tip twitches, and closed eyelids.
 * - On click: stands up, performs small playful hops, displays a floating "Ruff!" bubble,
 *   plays a synthesized Web Audio Husky bark, wags its tail excitedly, then curls back to sleep.
 */
export default class Husky {
    constructor() {
        this.experience = new Experience()
        this.resources = this.experience.resources
        this.scene = this.experience.scene
        this.world = this.experience.world
        this.time = this.experience.time

        this.group = new THREE.Group()
        this.group.name = 'huskyDog'

        this.bones = {}
        this.bindPose = {}
        this.sleepPose = {}
        this.standPose = {}
        this.eyeMaterials = []
        this.lights = []

        this.excitedTimer = 0
        this.bubbleTimer = 0
        this.wakeProgress = 0
        this.wakeBlend = 0
        this.jumpClock = 0
        this.blinkTimer = 3.0
        this.breathPhase = 0
        this.tailPhase = 0
        this._tmpQuat = new THREE.Quaternion()
        this._tmpEuler = new THREE.Euler()
        this._tailJoints = ['JNT_tail01', 'JNT_tail02', 'JNT_tail03', 'JNT_tail04', 'JNT_tail05', 'JNT_tail06']
        this.scale = 1.42
        this.baseRootY = -0.125 * this.scale

        this.setPlacementFromBed()
        this.setLighting()
        this.setModel()
        this.setBarkBubble()

        this.scene.add(this.group)
    }

    /**
     * Locates the cushioned inner pad surface of the dog bed inside the decoded room geometry
     * so the Husky rests cleanly centered on top of the cushion beside the bone.
     */
    setPlacementFromBed() {
        const bakedMesh = this.world?.baked?.model?.mesh
        const fallback = { x: 3.86, y: 0.362, z: -1.72 }

        if (!bakedMesh || !bakedMesh.geometry?.attributes?.position) {
            this.placement = fallback
            return
        }

        bakedMesh.updateMatrixWorld(true)
        const mat = bakedMesh.matrixWorld
        const posAttr = bakedMesh.geometry.attributes.position
        const v = new THREE.Vector3()

        const pts = []
        for (let i = 0; i < posAttr.count; i++) {
            v.fromBufferAttribute(posAttr, i).applyMatrix4(mat)
            if (v.x >= 3.22 && v.x <= 4.48 && v.z >= -2.98 && v.z <= -1.02 && v.y >= 0.04 && v.y <= 0.50) {
                pts.push({ x: v.x, y: v.y, z: v.z })
            }
        }

        if (pts.length < 40) {
            this.placement = fallback
            return
        }

        let minX = Infinity, maxX = -Infinity
        let minZ = Infinity, maxZ = -Infinity
        for (const p of pts) {
            if (p.x < minX) minX = p.x
            if (p.x > maxX) maxX = p.x
            if (p.z < minZ) minZ = p.z
            if (p.z > maxZ) maxZ = p.z
        }

        const cx = THREE.MathUtils.clamp((minX + maxX) * 0.5, 3.74, 4.00)
        const cz = THREE.MathUtils.clamp((minZ + maxZ) * 0.5 + 0.16, -2.02, -1.56)

        const padYs = []
        for (const p of pts) {
            if (Math.abs(p.x - cx) <= 0.28 && Math.abs(p.z - cz) <= 0.32 && p.y >= 0.24 && p.y <= 0.42) {
                padYs.push(p.y)
            }
        }
        padYs.sort((a, b) => a - b)

        const cushionY = padYs.length > 0
            ? THREE.MathUtils.clamp(padYs[Math.floor(padYs.length * 0.65)], 0.33, 0.39)
            : fallback.y

        this.placement = { x: cx, y: cushionY, z: cz }
    }

    /**
     * Adds physically-matched room bounce lights affecting only MeshStandardMaterial (the Husky),
     * leaving all existing ShaderMaterial room & screen geometry untouched.
     */
    setLighting() {
        this.hemiLight = new THREE.HemisphereLight('#f6efe9', '#2b1e2a', 1.25)
        this.scene.add(this.hemiLight)

        this.keyLight = new THREE.DirectionalLight('#fff4ea', 0.95)
        this.keyLight.position.set(1.2, 4.2, 0.8)
        this.keyLight.target.position.set(this.placement.x, this.placement.y + 0.45, this.placement.z)
        this.scene.add(this.keyLight)
        this.scene.add(this.keyLight.target)

        this.deskFillLight = new THREE.PointLight('#ff6700', 0.95, 5.5, 1.5)
        this.deskFillLight.position.set(1.8, 1.6, -3.2)
        this.scene.add(this.deskFillLight)

        this.tvFillLight = new THREE.PointLight('#ff115e', 1.15, 5.0, 1.5)
        this.tvFillLight.position.set(4.15, 1.4, 0.45)
        this.scene.add(this.tvFillLight)

        this.lights.push(this.hemiLight, this.keyLight, this.keyLight.target, this.deskFillLight, this.tvFillLight)
    }

    /**
     * Normalizes WEIGHTS_0 so each vertex's 4 skin weights sum cleanly to 1.0.
     */
    normalizeSkinWeights(geometry) {
        const skinWeight = geometry?.attributes?.skinWeight
        if (!skinWeight) return
        for (let i = 0; i < skinWeight.count; i++) {
            const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i)
            if (sum > 1e-6) {
                const inv = 1 / sum
                skinWeight.setXYZW(
                    i,
                    skinWeight.getX(i) * inv,
                    skinWeight.getY(i) * inv,
                    skinWeight.getZ(i) * inv,
                    skinWeight.getW(i) * inv
                )
            }
        }
        skinWeight.needsUpdate = true
    }

    /**
     * Photorealistic procedural glacier-blue Siberian Husky eye shader.
     */
    createEyeMaterial(eyeCenter, gazeDir) {
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                uCenter: { value: eyeCenter },
                uGaze: { value: gazeDir.clone().normalize() },
                uNightMix: { value: 1.0 }
            },
            vertexShader: `
                varying vec3 vLocalPos;
                varying vec3 vWorldPos;
                varying vec3 vWorldNormal;

                void main() {
                    vLocalPos = position;
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    vWorldNormal = normalize(mat3(modelMatrix) * normal);
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: `
                uniform vec3 uCenter;
                uniform vec3 uGaze;
                uniform float uNightMix;

                varying vec3 vLocalPos;
                varying vec3 vWorldPos;
                varying vec3 vWorldNormal;

                void main() {
                    vec3 dir = normalize(vLocalPos - uCenter);
                    float c = dot(dir, normalize(uGaze));

                    vec3 upRef = vec3(0.0, 1.0, 0.0);
                    vec3 rightAxis = normalize(cross(upRef, uGaze));
                    vec3 upAxis = cross(uGaze, rightAxis);
                    float angle = atan(dot(dir, upAxis), dot(dir, rightAxis));
                    float fiber = sin(angle * 22.0) * 0.5 + sin(angle * 47.0) * 0.35 + sin(angle * 7.0) * 0.15;

                    vec3 sclera = vec3(0.76, 0.74, 0.71) * smoothstep(0.60, 0.88, c);
                    vec3 limbalDark = vec3(0.05, 0.11, 0.18);
                    vec3 irisOuter = vec3(0.16, 0.46, 0.68);
                    vec3 irisInner = vec3(0.42, 0.79, 0.96);
                    float irisT = smoothstep(0.87, 0.965, c);
                    vec3 irisCol = mix(irisOuter, irisInner, clamp(irisT + fiber * 0.22, 0.0, 1.0));
                    irisCol = mix(limbalDark, irisCol, smoothstep(0.855, 0.895, c));

                    vec3 baseCol = mix(sclera, irisCol, smoothstep(0.845, 0.868, c));
                    baseCol = mix(baseCol, vec3(0.03, 0.035, 0.045), smoothstep(0.958, 0.972, c));

                    float ambientScale = mix(0.95, 0.72, uNightMix);
                    vec3 n = normalize(vWorldNormal);
                    vec3 viewDir = normalize(cameraPosition - vWorldPos);
                    vec3 keyDir = normalize(vec3(-0.5, 0.85, 0.55));
                    float ndl = max(dot(n, keyDir), 0.0);
                    vec3 halfVec = normalize(keyDir + viewDir);
                    float glint = pow(max(dot(n, halfVec), 0.0), 72.0) * 0.92;

                    vec3 finalCol = baseCol * (0.48 + 0.52 * ndl) * ambientScale + vec3(glint);
                    gl_FragColor = vec4(finalCol, 1.0);
                }
            `
        })
        this.eyeMaterials.push(mat)
        return mat
    }

    /**
     * Reconstructs exact symmetrical bind-pose local bone transforms from skeleton.boneInverses
     * so both Sleeping and Standing-Jump poses build cleanly without AnimationMixer drift.
     */
    buildBindLocalPose(bodyMesh) {
        const skeleton = bodyMesh?.skeleton
        if (!skeleton) return

        this.root.updateMatrixWorld(true)
        const bodyWorld = bodyMesh.matrixWorld.clone()
        const bindWorldByBone = new Map()

        skeleton.bones.forEach((bone, idx) => {
            const inv = skeleton.boneInverses[idx]
            if (!inv) return
            const bindWorld = new THREE.Matrix4().multiplyMatrices(bodyWorld, inv.clone().invert())
            bindWorldByBone.set(bone, bindWorld)
        })

        for (const [bone, worldMat] of bindWorldByBone.entries()) {
            const parent = bone.parent
            const parentWorld = bindWorldByBone.get(parent) || parent?.matrixWorld
            if (!parentWorld) continue
            const localMat = new THREE.Matrix4().multiplyMatrices(parentWorld.clone().invert(), worldMat)
            const pos = new THREE.Vector3()
            const quat = new THREE.Quaternion()
            const scl = new THREE.Vector3()
            localMat.decompose(pos, quat, scl)
            const cleanName = (bone.name || '').replace(/^DOGSTUDIO_RIG:?/, '')
            this.bindPose[cleanName] = { pos, quat }
        }
    }

    /**
     * Generates a target pose dictionary by applying explicit Euler deltas onto clean bindPose transforms.
     */
    createPoseSnapshot(deltaPos = {}, deltaRot = {}) {
        const pose = {}
        for (const [name, base] of Object.entries(this.bindPose)) {
            const pos = base.pos.clone()
            const quat = base.quat.clone()
            if (deltaPos[name]) {
                pos.add(new THREE.Vector3(...deltaPos[name]))
            }
            if (deltaRot[name]) {
                const [rx, ry, rz] = deltaRot[name]
                quat.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)))
            }
            pose[name] = { pos, quat }
        }
        return pose
    }

    setModel() {
        const gltf = this.resources.items.huskyModel
        const coatTex = this.resources.items.huskyCoatTexture
        const normalTex = this.resources.items.huskyNormalTexture
        if (!gltf || !gltf.scene) return

        if (coatTex) {
            coatTex.flipY = false
            coatTex.encoding = THREE.sRGBEncoding
            coatTex.anisotropy = 4
            coatTex.needsUpdate = true
        }
        if (normalTex) {
            normalTex.flipY = false
            normalTex.encoding = THREE.LinearEncoding
            normalTex.anisotropy = 4
            normalTex.needsUpdate = true
        }

        this.root = gltf.scene
        this.coatMaterial = new THREE.MeshStandardMaterial({
            map: coatTex || null,
            normalMap: normalTex || null,
            normalScale: new THREE.Vector2(1.45, 1.45),
            roughness: 0.86,
            metalness: 0.02,
            skinning: true
        })

        let bodyMesh = null
        this.root.traverse((child) => {
            const name = child.name || ''
            if (name.includes('BRANCHS') || name.includes('camera')) {
                child.visible = false
                return
            }

            if (child.isBone) {
                this.bones[name.replace(/^DOGSTUDIO_RIG:?/, '')] = child
            }

            if (child.isMesh) {
                child.frustumCulled = false
                if (name.includes('DOGSTUDIO_Reye')) {
                    child.material = this.createEyeMaterial(
                        new THREE.Vector3(7.59, 4.0, 4.05),
                        new THREE.Vector3(1.0, -0.04, 0.24)
                    )
                } else if (name.includes('DOGSTUDIO_Leye')) {
                    child.material = this.createEyeMaterial(
                        new THREE.Vector3(7.59, 4.0, -4.05),
                        new THREE.Vector3(1.0, -0.04, -0.24)
                    )
                } else if (name.includes('DOG_BODY_msh')) {
                    this.normalizeSkinWeights(child.geometry)
                    child.material = this.coatMaterial
                    this.bodyMesh = child
                    bodyMesh = child
                }
            }
        })

        // Reconstruct symmetrical clean bind pose directly from skeleton inverse matrices
        this.buildBindLocalPose(bodyMesh)

        // Pose 1 (Default): Peaceful sleeping curled pose resting squarely inside the dog bed cushion
        this.sleepPose = this.createPoseSnapshot(
            { JNT_chest: [0, -22.8, 0] },
            {
                JNT_spine01: [0, 0.22, -0.04],
                JNT_spine02: [0, 0.22, -0.04],
                JNT_spine03: [0, 0.22, 0.04],
                JNT_hips: [0, 0.22, 0.06],
                JNT_neck01: [0, -0.08, -0.44],
                JNT_neck02: [0, -0.08, -0.26],
                JNT_head: [0.06, 0.20, 0.36],
                JNT_L_UpperEyelid_ctrl: [0, 0, -0.78],
                JNT_R_UpperEyelid_ctrl: [0, 0, -0.78],
                JNT_L_LowerEyelid_ctrl: [0, 0, 0.35],
                JNT_R_LowerEyelid_ctrl: [0, 0, 0.35],
                JNT_L_foreleg01: [0.06, -0.18, -1.58],
                JNT_L_foreleg02: [0, 0, 0.16],
                JNT_L_foreleg03: [0, 0, 0.24],
                JNT_R_foreleg01: [-0.06, 0.18, -1.58],
                JNT_R_foreleg02: [0, 0, 0.16],
                JNT_R_foreleg03: [0, 0, 0.24],
                JNT_L_hindleg01: [0.16, 0.42, -0.82],
                JNT_L_hindleg02: [0, 0, 0.92],
                JNT_L_hindleg03: [0, 0, -0.35],
                JNT_R_hindleg01: [-0.16, -0.42, -0.82],
                JNT_R_hindleg02: [0, 0, 0.92],
                JNT_R_hindleg03: [0, 0, -0.35],
                JNT_tail01: [0, 0.48, -0.82],
                JNT_tail02: [0, 0.45, -0.22],
                JNT_tail03: [0, 0.42, -0.06],
                JNT_tail04: [0, 0.38, 0.0],
                JNT_tail05: [0, 0.30, 0.0],
                JNT_tail06: [0, 0.24, 0.0]
            }
        )

        // Pose 2 (Woken / Clicked): Upright alert standing posture ready for happy jumps & barking
        this.standPose = this.createPoseSnapshot(
            {},
            {
                JNT_neck01: [0, 0, 0.20],
                JNT_head: [0, 0.12, -0.10],
                JNT_L_ear01: [0, 0.06, 0.14],
                JNT_R_ear01: [0, -0.06, 0.14],
                JNT_tail01: [0, 0.28, -0.10],
                JNT_tail02: [0, 0.30, 0.12],
                JNT_tail03: [0, 0.28, 0.16],
                JNT_tail04: [0, 0.24, 0.16],
                JNT_tail05: [0, 0.20, 0.12],
                JNT_tail06: [0, 0.14, 0.08],
                JNT_L_foreleg01: [0, 0, -0.06],
                JNT_R_foreleg01: [0, 0, -0.06]
            }
        )

        // Apply sleeping posture immediately as initial frame
        for (const [name, tr] of Object.entries(this.sleepPose)) {
            const b = this.bones[name]
            if (b) {
                b.position.copy(tr.pos)
                b.quaternion.copy(tr.quat)
            }
        }

        // Balanced scale fitting both sleeping curl and standing jumps cleanly inside the bed & camera frame
        this.root.scale.setScalar(this.scale)
        this.root.position.set(0.14, this.baseRootY, 0.10)
        this.group.add(this.root)

        // Soft grounding shadow directly under the Husky
        const shadowCanvas = document.createElement('canvas')
        shadowCanvas.width = 128
        shadowCanvas.height = 128
        const sctx = shadowCanvas.getContext('2d')
        const grad = sctx.createRadialGradient(64, 64, 14, 64, 64, 62)
        grad.addColorStop(0, 'rgba(14, 9, 14, 0.52)')
        grad.addColorStop(0.68, 'rgba(14, 9, 14, 0.18)')
        grad.addColorStop(1, 'rgba(14, 9, 14, 0)')
        sctx.fillStyle = grad
        sctx.fillRect(0, 0, 128, 128)
        this.shadowPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(1.32, 1.48),
            new THREE.MeshBasicMaterial({
                map: new THREE.CanvasTexture(shadowCanvas),
                transparent: true,
                depthWrite: false
            })
        )
        this.shadowPlane.rotation.x = -Math.PI * 0.5
        this.shadowPlane.position.set(-0.04, 0.004, -0.02)
        this.group.add(this.shadowPlane)

        // Generous invisible click hitbox wrapping both sleeping and standing/jumping Husky
        this.hitProxy = new THREE.Mesh(
            new THREE.BoxGeometry(1.45, 1.65, 1.75),
            new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 })
        )
        this.hitProxy.position.set(0.02, 0.65, 0.04)
        this.hitProxy.name = 'huskyHitProxy'
        this.group.add(this.hitProxy)

        this.group.position.set(this.placement.x - 0.08, this.placement.y, this.placement.z - 0.06)
        this.group.rotation.y = -Math.PI * 0.34
    }

    /**
     * Crisp dark glassmorphic "Ruff!" bubble matching the room's HUD palette.
     */
    setBarkBubble() {
        const canvas = document.createElement('canvas')
        canvas.width = 256
        canvas.height = 128
        const ctx = canvas.getContext('2d')

        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.fillStyle = 'rgba(18, 14, 26, 0.90)'
        ctx.strokeStyle = 'rgba(255, 86, 150, 0.85)'
        ctx.lineWidth = 4
        ctx.beginPath()
        const x = 32, y = 20, w = 192, h = 76, r = 36
        ctx.moveTo(x + r, y)
        ctx.lineTo(x + w - r, y)
        ctx.quadraticCurveTo(x + w, y, x + w, y + r)
        ctx.lineTo(x + w, y + h - r)
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
        ctx.lineTo(x + r, y + h)
        ctx.quadraticCurveTo(x, y + h, x, y + h - r)
        ctx.lineTo(x, y + r)
        ctx.quadraticCurveTo(x, y, x + r, y)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()

        ctx.font = 'bold 38px "Plus Jakarta Sans", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#ffffff'
        ctx.fillText('Ruff!', 128, 58)

        const tex = new THREE.CanvasTexture(canvas)
        tex.encoding = THREE.sRGBEncoding
        this.barkBubble = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: tex,
                transparent: true,
                opacity: 0,
                depthTest: false,
                depthWrite: false
            })
        )
        this.barkBubble.renderOrder = 999
        this.barkBubble.scale.set(0.92, 0.46, 1)
        this.barkBubble.position.set(0.06, 1.36, 0.14)
        this.barkBubble.visible = false
        this.group.add(this.barkBubble)
    }

    /**
     * Synthesizes a realistic chesty two-syllable Husky "Ruff! Ruff!" bark via Web Audio API.
     */
    playBarkSound() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext
            if (!AudioCtx) return
            if (!this.audioCtx) {
                this.audioCtx = new AudioCtx()
            }
            if (this.audioCtx.state === 'suspended') {
                this.audioCtx.resume()
            }

            const ctx = this.audioCtx
            const now = ctx.currentTime

            const triggerBark = (start, fPeak, fEnd) => {
                const dur = 0.14

                // Chesty vocal cord pulse
                const osc = ctx.createOscillator()
                osc.type = 'sawtooth'
                osc.frequency.setValueAtTime(fPeak * 0.72, start)
                osc.frequency.exponentialRampToValueAtTime(fPeak, start + 0.028)
                osc.frequency.exponentialRampToValueAtTime(fEnd, start + dur)

                const throatFilter = ctx.createBiquadFilter()
                throatFilter.type = 'bandpass'
                throatFilter.frequency.setValueAtTime(560, start)
                throatFilter.frequency.exponentialRampToValueAtTime(310, start + dur)
                throatFilter.Q.value = 2.4

                const vGain = ctx.createGain()
                vGain.gain.setValueAtTime(0.001, start)
                vGain.gain.linearRampToValueAtTime(0.28, start + 0.02)
                vGain.gain.exponentialRampToValueAtTime(0.001, start + dur)

                osc.connect(throatFilter)
                throatFilter.connect(vGain)
                vGain.connect(ctx.destination)
                osc.start(start)
                osc.stop(start + dur + 0.01)

                // Breathy snout puff ("rff")
                const nLen = Math.floor(ctx.sampleRate * 0.11)
                const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate)
                const ch = nBuf.getChannelData(0)
                for (let i = 0; i < nLen; i++) ch[i] = Math.random() * 2 - 1
                const nSrc = ctx.createBufferSource()
                nSrc.buffer = nBuf

                const nFilter = ctx.createBiquadFilter()
                nFilter.type = 'bandpass'
                nFilter.frequency.setValueAtTime(920, start)
                nFilter.Q.value = 1.6

                const nGain = ctx.createGain()
                nGain.gain.setValueAtTime(0.001, start)
                nGain.gain.linearRampToValueAtTime(0.11, start + 0.015)
                nGain.gain.exponentialRampToValueAtTime(0.001, start + 0.11)

                nSrc.connect(nFilter)
                nFilter.connect(nGain)
                nGain.connect(ctx.destination)
                nSrc.start(start)
            }

            triggerBark(now + 0.36, 315, 145)
            triggerBark(now + 1.00, 345, 155)
            triggerBark(now + 1.64, 330, 150)
        } catch {
            // Audio unavailable or blocked cleanly
        }
    }

    /**
     * Wakes the sleeping Husky: stands up, performs 3 natural crouching jumps with 3 "Ruff!" barks, then returns to sleep.
     */
    pet() {
        // Prevent overlapping clicks from queuing more than 3 jumps and 3 barks
        if (this.excitedTimer > 0 && this.jumpClock < 2.20) {
            return
        }
        this.excitedTimer = 2.42
        this.bubbleTimer = 2.12
        this.jumpClock = 0
        this.playBarkSound()
    }

    applyAdditiveEuler(boneName, rx, ry, rz) {
        const bone = this.bones[boneName]
        if (!bone) return
        this._tmpEuler.set(rx, ry, rz)
        this._tmpQuat.setFromEuler(this._tmpEuler)
        bone.quaternion.multiply(this._tmpQuat)
    }

    update() {
        if (!this.root) return

        const dt = Math.min((this.time.delta || 16) * 0.001, 0.05)
        const t = this.time.elapsed * 0.001

        // Sync room lighting & eyes with Day/Night shader (balanced so coat matches cushion ambient levels)
        const nightVal = this.world?.baked?.model?.material?.uniforms?.uNightMix?.value ?? 1.0
        if (this.deskFillLight) this.deskFillLight.intensity = THREE.MathUtils.lerp(0.18, 0.62, nightVal)
        if (this.tvFillLight) this.tvFillLight.intensity = THREE.MathUtils.lerp(0.20, 0.72, nightVal)
        if (this.hemiLight) this.hemiLight.intensity = THREE.MathUtils.lerp(1.05, 0.72, nightVal)
        if (this.keyLight) this.keyLight.intensity = THREE.MathUtils.lerp(0.85, 0.55, nightVal)
        for (const em of this.eyeMaterials) {
            em.uniforms.uNightMix.value = nightVal
        }

        // State machine: Sleeping (default, wakeProgress=0) <-> Awake & Jumping (clicked, wakeProgress=1)
        const isWaking = this.excitedTimer > 0
        if (this.excitedTimer > 0) {
            this.excitedTimer = Math.max(0, this.excitedTimer - dt)
            this.jumpClock += dt
        }
        if (this.bubbleTimer > 0) {
            this.bubbleTimer = Math.max(0, this.bubbleTimer - dt)
        }

        // Linear progress ramped smoothly via cubic smoothstep: crisp 0.24s stand-up, silky 1.15s lie-down
        if (isWaking) {
            this.wakeProgress = Math.min(1, this.wakeProgress + dt / 0.24)
        } else {
            this.wakeProgress = Math.max(0, this.wakeProgress - dt / 1.15)
        }

        const smoothstep = (x) => {
            const v = Math.max(0, Math.min(1, x))
            return v * v * (3 - 2 * v)
        }
        this.wakeBlend = smoothstep(this.wakeProgress)
        // Staged easing: limbs fold gently ahead of chest drop so front paws glide cleanly across cushion
        const foldW = smoothstep((this.wakeProgress - 0.14) / 0.86)
        const chestW = smoothstep(this.wakeProgress * 1.08)
        const midBend = Math.sin(this.wakeBlend * Math.PI)

        // 1. Slerp all bones cleanly with staged timing between Sleep Pose and Standing Pose
        for (const [name, sleepTr] of Object.entries(this.sleepPose)) {
            const bone = this.bones[name]
            const standTr = this.standPose[name]
            if (!bone || !standTr) continue
            const w = name === 'JNT_chest' ? chestW : name.includes('leg') ? foldW : this.wakeBlend
            bone.position.lerpVectors(sleepTr.pos, standTr.pos, w)
            bone.quaternion.slerpQuaternions(sleepTr.quat, standTr.quat, w)
        }

        // Natural mid-transition elbow/knee fold while rising or curling back onto the bed
        if (midBend > 0.001) {
            this.applyAdditiveEuler('JNT_L_foreleg02', 0, 0, 0.55 * midBend)
            this.applyAdditiveEuler('JNT_R_foreleg02', 0, 0, 0.55 * midBend)
            this.applyAdditiveEuler('JNT_L_hindleg02', 0, 0, -0.52 * midBend)
            this.applyAdditiveEuler('JNT_R_hindleg02', 0, 0, -0.52 * midBend)
        }

        // 2. Compute lively layered animations with continuous integrated phase (prevents freq-modulation jitter!)
        const sleepWeight = 1.0 - this.wakeBlend
        const excitedWeight = this.wakeBlend
        const headSleepWeight = smoothstep((0.28 - this.wakeProgress) / 0.28)
        const headWakeWeight = smoothstep((this.wakeProgress - 0.72) / 0.28)

        // Clear visible breathing cycle (deep rhythmic chest rise/fall while sleeping; panting when excited)
        const breathFreq = THREE.MathUtils.lerp(1.9, 5.2, excitedWeight)
        this.breathPhase += dt * breathFreq
        const breath = Math.sin(this.breathPhase)
        if (this.bones['JNT_chest']) {
            this.bones['JNT_chest'].position.y += breath * THREE.MathUtils.lerp(1.25, 0.45, excitedWeight)
        }
        const ribExpand = 1.0 + breath * THREE.MathUtils.lerp(0.065, 0.035, excitedWeight)
        if (this.bones['JNT_breathingL']) this.bones['JNT_breathingL'].scale.setScalar(ribExpand)
        if (this.bones['JNT_breathingR']) this.bones['JNT_breathingR'].scale.setScalar(ribExpand)

        // Subtle head dream rise strictly once settled in sleep
        if (headSleepWeight > 0.01) {
            this.applyAdditiveEuler('JNT_neck01', 0, 0, breath * 0.035 * headSleepWeight)
            this.applyAdditiveEuler('JNT_head', 0, Math.sin(t * 0.6) * 0.02 * headSleepWeight, breath * -0.02 * headSleepWeight)
        }

        // Strictly 3 natural canine jumps (crouch anticipation -> parabolic hop -> cushioned landing) + 3 "Ruff!" barks
        const jumpStart = 0.20
        const jumpPeriod = 0.64
        const jumpCount = 3
        const jumpEnd = jumpStart + jumpCount * jumpPeriod

        let hopY = 0
        let activeCycleFrac = -1
        if (this.excitedTimer > 0 && this.jumpClock >= jumpStart && this.jumpClock < jumpEnd) {
            const localT = this.jumpClock - jumpStart
            const hopCycle = localT / jumpPeriod
            activeCycleFrac = hopCycle - Math.floor(hopCycle)

            if (excitedWeight > 0.35) {
                const p = activeCycleFrac
                let crouch = 0
                let pitchUp = 0
                let airTuck = 0
                let pushKick = 0
                let barkPop = 0
                let earLag = 0

                if (p < 0.22) {
                    // Phase A: Coiled spring anticipation while paws remain planted on cushion
                    crouch = Math.sin((p / 0.22) * Math.PI)
                    pitchUp = -0.06 * crouch
                } else if (p < 0.68) {
                    // Phase B: Parabolic front-first playful bark hop (~11.5cm realistic bound)
                    const a = (p - 0.22) / 0.46
                    const arc = 4 * a * (1 - a)
                    hopY = arc * 0.115 * excitedWeight
                    pitchUp = (a < 0.58
                        ? Math.sin((a / 0.58) * Math.PI) * 0.20
                        : -Math.sin(((a - 0.58) / 0.42) * Math.PI * 0.85) * 0.12) * excitedWeight
                    airTuck = Math.pow(arc, 0.85) * excitedWeight
                    pushKick = Math.max(0, 1 - a * 3.4) * excitedWeight
                    barkPop = Math.sin(Math.min(1, Math.max(0, (a - 0.05) / 0.75)) * Math.PI) * excitedWeight
                    earLag = -0.10 * arc * excitedWeight
                } else {
                    // Phase C: Front-first landing shock absorption & rebound
                    const l = (p - 0.68) / 0.32
                    const squash = Math.sin(l * Math.PI)
                    crouch = squash * 0.90
                    pitchUp = -0.08 * squash
                    earLag = 0.24 * squash
                }

                const cW = crouch * excitedWeight
                if (this.bones['JNT_chest']) {
                    this.bones['JNT_chest'].position.y -= cW * 4.2
                }
                this.applyAdditiveEuler('JNT_chest', 0, 0, -pitchUp)
                this.applyAdditiveEuler('JNT_spine01', 0, 0, pitchUp * 0.24)
                this.applyAdditiveEuler('JNT_spine02', 0, 0, pitchUp * 0.20)
                this.applyAdditiveEuler('JNT_hips', 0, 0, pitchUp * 0.18 + cW * 0.09)

                // Joint-verified foreleg flexion (folds elbows/wrists cleanly during crouch & air-tuck)
                const f1 = 0.36 * cW - 0.24 * airTuck
                const f2 = 0.46 * cW - 0.42 * airTuck
                const f3 = -0.34 * cW + 0.32 * airTuck
                this.applyAdditiveEuler('JNT_L_foreleg01', 0, 0, f1)
                this.applyAdditiveEuler('JNT_L_foreleg02', 0, 0, f2)
                this.applyAdditiveEuler('JNT_L_foreleg03', 0, 0, f3)
                this.applyAdditiveEuler('JNT_R_foreleg01', 0, 0, f1)
                this.applyAdditiveEuler('JNT_R_foreleg02', 0, 0, f2)
                this.applyAdditiveEuler('JNT_R_foreleg03', 0, 0, f3)

                // Joint-verified hindleg coil -> push-off extension -> airborne tuck
                const h1 = -0.38 * cW + 0.28 * pushKick - 0.20 * airTuck
                const h2 = -0.40 * cW - 0.14 * pushKick - 0.32 * airTuck
                const h3 = 0.34 * cW - 0.10 * pushKick + 0.28 * airTuck
                this.applyAdditiveEuler('JNT_L_hindleg01', 0, 0, h1)
                this.applyAdditiveEuler('JNT_L_hindleg02', 0, 0, h2)
                this.applyAdditiveEuler('JNT_L_hindleg03', 0, 0, h3)
                this.applyAdditiveEuler('JNT_R_hindleg01', 0, 0, h1)
                this.applyAdditiveEuler('JNT_R_hindleg02', 0, 0, h2)
                this.applyAdditiveEuler('JNT_R_hindleg03', 0, 0, h3)

                // Expressive gaze stabilization, ear follow-through, and muzzle bark lift
                this.applyAdditiveEuler('JNT_neck01', 0, 0, -pitchUp * 0.30 + 0.08 * barkPop)
                this.applyAdditiveEuler('JNT_head', 0, 0.06 * barkPop, 0.06 * barkPop - 0.05 * cW)
                this.applyAdditiveEuler('JNT_L_ear01', 0, 0, -earLag)
                this.applyAdditiveEuler('JNT_R_ear01', 0, 0, -earLag)
                this.applyAdditiveEuler('JNT_L_Babine', 0, 0, 0.22 * barkPop)
                this.applyAdditiveEuler('JNT_R_Babine', 0, 0, 0.22 * barkPop)
                this.applyAdditiveEuler('JNT_L_Eyebrow_ctrl', 0, 0, 0.16 * barkPop)
                this.applyAdditiveEuler('JNT_R_Eyebrow_ctrl', 0, 0, 0.16 * barkPop)
            }
        } else if (headWakeWeight > 0.01) {
            this.applyAdditiveEuler('JNT_head', 0, Math.sin(t * 3.2) * 0.08 * headWakeWeight, 0.08 * headWakeWeight)
        }

        const groundRootY = THREE.MathUtils.lerp(this.baseRootY, -0.165 * this.scale, this.wakeBlend) + 0.045 * midBend
        this.root.position.y = groundRootY + hopY
        if (this.shadowPlane) {
            const shadowScale = 1.0 - hopY * 1.4
            this.shadowPlane.scale.setScalar(shadowScale)
            this.shadowPlane.material.opacity = Math.max(0.22, 1.0 - hopY * 3.8)
        }

        // Tail animation using accumulated phase so decelerating from wag -> sleep is 100% silky with zero jitter
        const tailFreq = THREE.MathUtils.lerp(1.4, 13.5, excitedWeight)
        const tailAmp = THREE.MathUtils.lerp(0.035, 0.22, excitedWeight)
        this.tailPhase += dt * tailFreq
        for (let i = 0; i < this._tailJoints.length; i++) {
            const w = Math.sin(this.tailPhase - i * 0.35) * tailAmp * (1.0 - i * 0.06)
            this.applyAdditiveEuler(this._tailJoints[i], 0, w, w * 0.25)
        }

        // Eyelid blink while awake (keep closed during sleep via sleepPose)
        if (excitedWeight > 0.3) {
            this.blinkTimer -= dt
            let blink = 0
            if (this.blinkTimer <= 0) {
                if (this.blinkTimer > -0.16) {
                    blink = Math.sin(((-this.blinkTimer) / 0.16) * Math.PI)
                } else {
                    this.blinkTimer = 2.4 + Math.random() * 2.2
                }
            }
            if (blink > 0) {
                this.applyAdditiveEuler('JNT_L_UpperEyelid_ctrl', 0, 0, -blink * 0.45 * excitedWeight)
                this.applyAdditiveEuler('JNT_R_UpperEyelid_ctrl', 0, 0, -blink * 0.45 * excitedWeight)
            }
        }

        // Attentive periodic ear twitch (both sleeping dreams and awake curiosity)
        const earTwitch = Math.pow(Math.max(0, Math.sin(t * 0.9)), 30) * Math.sin(t * 25.0) * 0.14
        this.applyAdditiveEuler('JNT_L_ear01', 0, 0, earTwitch)
        this.applyAdditiveEuler('JNT_R_ear01', 0, 0, -earTwitch * 0.4)

        // Floating "Ruff!" bubble pulses strictly 3 times right on takeoff/bark across the 3 jumps
        if (this.barkBubble) {
            if (this.bubbleTimer > 0 && activeCycleFrac >= 0.20 && activeCycleFrac < 0.86) {
                const p = (activeCycleFrac - 0.20) / 0.66
                const alpha = p < 0.15
                    ? p / 0.15
                    : p > 0.78
                        ? (1 - p) / 0.22
                        : 1
                const popScale = 0.84 + 0.12 * Math.sin(p * Math.PI)
                this.barkBubble.visible = true
                this.barkBubble.material.opacity = Math.max(0, Math.min(1, alpha))
                this.barkBubble.scale.set(popScale, popScale * 0.5, 1)
                this.barkBubble.position.y = 1.36 + hopY + 0.04 * Math.sin(p * Math.PI)
            } else {
                this.barkBubble.visible = false
                this.barkBubble.material.opacity = 0
            }
        }
    }

    destroy() {
        if (this.coatMaterial) this.coatMaterial.dispose()
        for (const em of this.eyeMaterials) em.dispose()
        for (const l of this.lights) {
            this.scene.remove(l)
            if (l.dispose) l.dispose()
        }
        if (this.audioCtx && this.audioCtx.close) {
            this.audioCtx.close().catch(() => {})
        }
    }
}
