import * as THREE from 'three'
import Experience from './Experience.js'

/**
 * Loads the sculpted, skeletal-rigged 3D Siberian Husky (.glb), computes smooth continuous
 * vertex normals across coat seams, poses its bones into a natural resting sphinx posture
 * on the floor dog bed, and reacts smoothly to room Day/Night lighting and click-to-pet input.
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

        this.materials = []
        this.bones = {}
        this.restPose = {}
        this.happyTimer = 0

        this.setPlacementFromBed()
        this.setModel()

        this.scene.add(this.group)
    }

    /**
     * Locates the cushioned inner pad surface of the dog bed inside the decoded room geometry
     * so the Husky rests flush on top of the cushion beside the bone.
     */
    setPlacementFromBed() {
        const bakedMesh = this.world?.baked?.model?.mesh
        const fallback = { x: 3.86, y: 0.362, z: -1.74 }

        if (!bakedMesh || !bakedMesh.geometry?.attributes?.position) {
            this.placement = fallback
            return
        }

        bakedMesh.updateMatrixWorld(true)
        const mat = bakedMesh.matrixWorld
        const posAttr = bakedMesh.geometry.attributes.position
        const v = new THREE.Vector3()

        // Measured dog-bed footprint beside the right desk cabinet and Switch console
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

        const cx = THREE.MathUtils.clamp((minX + maxX) * 0.5, 3.72, 4.02)
        const cz = THREE.MathUtils.clamp((minZ + maxZ) * 0.5 + 0.16, -2.05, -1.55)

        // Sample flat inner cushion top (excluding side skirts & raised outer bolsters)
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
     * Welds vertex normals across coincident 3D positions so coat primitives shade smoothly
     * without faceted low-poly edges, while keeping bone weights and UV indices intact.
     */
    smoothSharedCoatNormals(meshes) {
        const normalAccum = new Map()
        const keyFor = (x, y, z) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)},${Math.round(z * 1e6)}`

        for (const mesh of meshes) {
            const pos = mesh.geometry?.attributes?.position
            const norm = mesh.geometry?.attributes?.normal
            if (!pos || !norm) continue

            for (let i = 0; i < pos.count; i++) {
                const k = keyFor(pos.getX(i), pos.getY(i), pos.getZ(i))
                let acc = normalAccum.get(k)
                if (!acc) {
                    acc = new THREE.Vector3()
                    normalAccum.set(k, acc)
                }
                acc.x += norm.getX(i)
                acc.y += norm.getY(i)
                acc.z += norm.getZ(i)
            }
        }

        for (const acc of normalAccum.values()) {
            if (acc.lengthSq() > 1e-8) acc.normalize()
        }

        for (const mesh of meshes) {
            const pos = mesh.geometry?.attributes?.position
            const norm = mesh.geometry?.attributes?.normal
            if (!pos || !norm) continue

            for (let i = 0; i < pos.count; i++) {
                const acc = normalAccum.get(keyFor(pos.getX(i), pos.getY(i), pos.getZ(i)))
                if (acc) {
                    norm.setXYZ(i, acc.x, acc.y, acc.z)
                }
            }
            norm.needsUpdate = true
        }
    }

    /**
     * Creates a skinned studio shader material synchronized with the room's baked Day/Night mode
     * and floor bounce lighting (warm orange desk light + magenta TV glow).
     */
    createSkinnedHuskyMaterial(hexColor, options = {}) {
        const bakedUniforms = this.world?.baked?.model?.material?.uniforms
        const mat = new THREE.ShaderMaterial({
            skinning: true,
            uniforms: {
                uColor: { value: new THREE.Color(hexColor) },
                uDeskGlow: { value: new THREE.Color('#ff6700') },
                uTvGlow: { value: new THREE.Color('#ff115e') },
                uNightMix: { value: bakedUniforms?.uNightMix?.value ?? 1.0 },
                uSpecular: { value: options.specular ?? 0.08 },
                uRimStrength: { value: options.rim ?? 0.16 },
                uEmissive: { value: options.emissive ?? 0.0 }
            },
            vertexShader: `
                varying vec3 vWorldPos;
                varying vec3 vWorldNormal;

                #include <common>
                #include <skinning_pars_vertex>

                void main() {
                    #include <beginnormal_vertex>
                    #include <skinbase_vertex>
                    #include <skinnormal_vertex>

                    #include <begin_vertex>
                    #include <skinning_vertex>

                    vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
                    vWorldPos = worldPos.xyz;
                    vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
                    gl_Position = projectionMatrix * viewMatrix * worldPos;
                }
            `,
            fragmentShader: `
                uniform vec3 uColor;
                uniform vec3 uDeskGlow;
                uniform vec3 uTvGlow;
                uniform float uNightMix;
                uniform float uSpecular;
                uniform float uRimStrength;
                uniform float uEmissive;

                varying vec3 vWorldPos;
                varying vec3 vWorldNormal;

                void main() {
                    vec3 n = normalize(vWorldNormal);
                    vec3 keyDir = normalize(vec3(-0.62, 0.85, 0.52));
                    float ndl = max(dot(n, keyDir), 0.0);

                    // Soft natural subsurface/studio wrap matching room furniture lightmaps
                    float wrapNdl = max((dot(n, keyDir) + 0.35) / 1.35, 0.0);
                    float hemi = n.y * 0.5 + 0.5;
                    vec3 dayShade = mix(vec3(0.46, 0.44, 0.48), vec3(1.04, 1.01, 0.98), hemi * 0.52 + wrapNdl * 0.48);
                    vec3 nightShade = mix(vec3(0.24, 0.21, 0.29), vec3(0.84, 0.80, 0.90), hemi * 0.48 + wrapNdl * 0.52);
                    vec3 col = uColor * mix(dayShade, nightShade, uNightMix);

                    // Soft cushion contact darkening near bed level
                    float cushionAo = mix(0.74, 1.0, smoothstep(0.35, 0.62, vWorldPos.y));
                    col *= cushionAo;

                    // Subtle directional room bounce from desk strip & TV backlight
                    float deskHit = max(dot(n, normalize(vec3(-0.52, 0.32, -0.78))), 0.0);
                    float tvHit = max(dot(n, normalize(vec3(0.45, 0.35, 0.82))), 0.0);
                    col += uDeskGlow * deskHit * mix(0.06, 0.20, uNightMix);
                    col += uTvGlow * tvHit * mix(0.08, 0.26, uNightMix);

                    // Soft fur Fresnel sheen + eye/nose specular catchlight
                    vec3 viewDir = normalize(cameraPosition - vWorldPos);
                    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.2) * uRimStrength;
                    col += mix(vec3(0.85, 0.88, 0.95), uTvGlow, 0.35 * uNightMix) * fresnel;

                    vec3 halfVec = normalize(keyDir + viewDir);
                    float spec = pow(max(dot(n, halfVec), 0.0), 36.0) * uSpecular;
                    col += vec3(spec);

                    col = mix(col, uColor, uEmissive);

                    gl_FragColor = vec4(col, 1.0);
                }
            `
        })
        this.materials.push(mat)
        return mat
    }

    rotateBoneDelta(boneName, rx, ry, rz) {
        const bone = this.bones[boneName]
        if (!bone) return
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz))
        bone.quaternion.multiply(q)
    }

    setModel() {
        const gltf = this.resources.items.huskyModel
        if (!gltf || !gltf.scene) return

        this.root = gltf.scene
        this.root.scale.setScalar(0.28)

        // Material mapping preserving realistic Siberian Husky coat contrast, wet nose & icy-blue iris
        const materialPalette = {
            'Material': this.createSkinnedHuskyMaterial('#464d59', { specular: 0.06, rim: 0.14 }),      // Slate-grey outer coat
            'Material.001': this.createSkinnedHuskyMaterial('#e9e8e4', { specular: 0.06, rim: 0.12 }),  // Warm ivory chest, paws, mask
            'Material.006': this.createSkinnedHuskyMaterial('#17181d', { specular: 0.65, rim: 0.06 }),  // Nose & dark eye trim
            'Material.003': this.createSkinnedHuskyMaterial('#5ccfff', { specular: 0.45, rim: 0.0, emissive: 0.25 }), // Ice-blue iris
            'Material.002': this.createSkinnedHuskyMaterial('#0e1015', { specular: 0.85, rim: 0.0 })    // Deep glossy pupil
        }

        const coatMeshes = []
        this.root.traverse((child) => {
            if (child.isBone) {
                this.bones[child.name] = child
            }
            if (child.isMesh) {
                const matName = child.material?.name || ''
                if (matName === 'Material' || matName === 'Material.001') {
                    coatMeshes.push(child)
                }
                if (materialPalette[matName]) {
                    child.material = materialPalette[matName]
                }
                child.frustumCulled = false
            }
        })

        // Smooth faceted low-poly edges across grey & ivory coat primitives
        this.smoothSharedCoatNormals(coatMeshes)

        // Apply verified resting sphinx pose so chest, belly, paws & folded haunches lie flush on bed
        if (this.bones['Body']) {
            this.bones['Body'].position.z -= 0.0092
        }
        this.rotateBoneDelta('Back', 0.10, 0.08, 0)
        this.rotateBoneDelta('Torso', 0.04, 0.10, 0.03)
        this.rotateBoneDelta('Torso2', 0.04, 0.08, 0.02)
        this.rotateBoneDelta('Torso3', -0.14, 0.06, 0)

        // Front legs stretched naturally forward onto cushion
        this.rotateBoneDelta('FrontShoulder.L', -0.10, 0.06, 0.06)
        this.rotateBoneDelta('FrontUpperLeg.L', 1.15, 0.0, 0.06)
        this.rotateBoneDelta('FrontLowerLeg.L', -1.55, 0.0, -0.04)
        this.rotateBoneDelta('FrontShoulder.R', -0.10, -0.06, -0.06)
        this.rotateBoneDelta('FrontUpperLeg.R', 1.15, 0.0, -0.06)
        this.rotateBoneDelta('FrontLowerLeg.R', -1.55, 0.0, 0.04)

        // Hind legs tucked horizontally forward beside flanks
        this.rotateBoneDelta('BackLeg.L', -1.20, 0.0, -0.35)
        this.rotateBoneDelta('BackUpperLeg.L', 1.60, 0.0, 0.0)
        this.rotateBoneDelta('BackLowerLeg.L', 1.40, 0.0, 0.0)
        this.rotateBoneDelta('BackLeg.R', -1.20, 0.0, 0.35)
        this.rotateBoneDelta('BackUpperLeg.R', 1.60, 0.0, 0.0)
        this.rotateBoneDelta('BackLowerLeg.R', 1.40, 0.0, 0.0)

        // Relaxed neck/head tilt + curled resting tail beside hip
        this.rotateBoneDelta('Neck1', 0.18, 0.18, 0)
        this.rotateBoneDelta('Head', -0.18, 0.14, 0.07)
        this.rotateBoneDelta('Tail1', -1.25, 0.25, 0.38)
        this.rotateBoneDelta('Tail2', -0.08, 0.20, 0.32)
        this.rotateBoneDelta('Tail3', 0.0, 0.15, 0.30)
        this.rotateBoneDelta('Tail4', 0.0, 0.12, 0.28)
        this.rotateBoneDelta('Tail5', 0.0, 0.10, 0.22)

        // Snapshot posed bone rest transforms for smooth layered procedural idle/petting motion
        const trackedBones = [
            'Body', 'Torso2', 'Torso3', 'Neck1', 'Neck2', 'Head',
            'Ear1.L', 'Ear1.R', 'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5'
        ]
        for (const name of trackedBones) {
            const b = this.bones[name]
            if (b) {
                this.restPose[name] = {
                    pos: b.position.clone(),
                    quat: b.quaternion.clone()
                }
            }
        }

        // Ground contact shadow on the bed cushion directly beneath the Husky
        const shadowCanvas = document.createElement('canvas')
        shadowCanvas.width = 128
        shadowCanvas.height = 128
        const sctx = shadowCanvas.getContext('2d')
        const grad = sctx.createRadialGradient(64, 64, 10, 64, 64, 62)
        grad.addColorStop(0, 'rgba(15, 10, 14, 0.48)')
        grad.addColorStop(0.7, 'rgba(15, 10, 14, 0.18)')
        grad.addColorStop(1, 'rgba(15, 10, 14, 0)')
        sctx.fillStyle = grad
        sctx.fillRect(0, 0, 128, 128)
        const shadowPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(0.68, 1.08),
            new THREE.MeshBasicMaterial({
                map: new THREE.CanvasTexture(shadowCanvas),
                transparent: true,
                depthWrite: false
            })
        )
        shadowPlane.rotation.x = -Math.PI * 0.5
        shadowPlane.position.set(0, 0.004, 0.06)
        this.group.add(shadowPlane)

        // Accurate invisible hit proxy wrapping the posed resting body for crisp hover/click petting
        this.hitProxy = new THREE.Mesh(
            new THREE.BoxGeometry(0.46, 0.58, 1.12),
            new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 })
        )
        this.hitProxy.position.set(0, 0.29, 0.08)
        this.hitProxy.name = 'huskyHitProxy'
        this.group.add(this.hitProxy)

        this.group.add(this.root)
        this.group.position.set(this.placement.x, this.placement.y, this.placement.z)
        this.group.rotation.y = -Math.PI * 0.36
    }

    /**
     * Triggered when the visitor clicks/pets the Husky in the room.
     */
    pet() {
        this.happyTimer = 3.0
    }

    applyAdditiveEuler(boneName, rx, ry, rz) {
        const bone = this.bones[boneName]
        const base = this.restPose[boneName]
        if (!bone || !base) return
        const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz))
        bone.quaternion.copy(base.quat).multiply(delta)
    }

    update() {
        if (!this.root) return

        const dt = Math.min((this.time.delta || 16) * 0.001, 0.05)
        const t = this.time.elapsed * 0.001

        if (this.happyTimer > 0) this.happyTimer = Math.max(0, this.happyTimer - dt)
        const excited = this.happyTimer > 0 ? Math.min(1, this.happyTimer / 0.7) : 0

        // Sync room Day/Night shader lighting
        const nightVal = this.world?.baked?.model?.material?.uniforms?.uNightMix?.value ?? 1.0
        for (const mat of this.materials) {
            mat.uniforms.uNightMix.value = nightVal
        }

        // 1. Subtle natural ribcage breathing + happy chest shift when petted
        const breath = Math.sin(t * 1.9)
        const bodyBase = this.restPose['Body']
        if (this.bones['Body'] && bodyBase) {
            this.bones['Body'].position.z = bodyBase.pos.z + breath * 0.00018 + excited * Math.abs(Math.sin(t * 9.0)) * 0.00025
        }
        this.applyAdditiveEuler('Torso2', breath * 0.025, 0, 0)
        this.applyAdditiveEuler('Torso3', -breath * 0.03, 0, 0)

        // 2. Smooth multi-joint skeletal tail wag (relaxed curl idle -> playful fast wag when petted)
        const wagFreq = THREE.MathUtils.lerp(2.2, 13.5, excited)
        const wagAmp = THREE.MathUtils.lerp(0.06, 0.28, excited)
        const wag = Math.sin(t * wagFreq) * wagAmp
        const wagTrail = Math.sin(t * wagFreq - 0.65) * wagAmp * 0.85
        this.applyAdditiveEuler('Tail1', 0, wag * 0.45, wag * 0.5)
        this.applyAdditiveEuler('Tail2', 0, wag * 0.6, wag * 0.7)
        this.applyAdditiveEuler('Tail3', 0, wagTrail * 0.7, wagTrail * 0.8)
        this.applyAdditiveEuler('Tail4', 0, wagTrail * 0.6, wagTrail * 0.7)
        this.applyAdditiveEuler('Tail5', 0, wagTrail * 0.5, wagTrail * 0.55)

        // 3. Natural head breathing, gentle room glance & friendly tilt when petted
        const neckPitch = -breath * 0.025 - 0.14 * excited
        const neckYaw = Math.sin(t * 0.55) * 0.05 + 0.14 * excited
        this.applyAdditiveEuler('Neck1', neckPitch, neckYaw, 0.08 * excited)
        this.applyAdditiveEuler('Head', -breath * 0.02 - 0.10 * excited, Math.sin(t * 0.55 - 0.4) * 0.04, 0.18 * excited)

        // 4. Occasional subtle ear flick & attentive perk when petted
        const earTwitch = Math.pow(Math.max(0, Math.sin(t * 1.1)), 28) * Math.sin(t * 26.0) * 0.14
        this.applyAdditiveEuler('Ear1.L', 0.12 * excited, 0, -0.08 * excited + earTwitch)
        this.applyAdditiveEuler('Ear1.R', 0.12 * excited, 0, 0.08 * excited - earTwitch * 0.35)
    }

    destroy() {
        for (const mat of this.materials) {
            mat.dispose()
        }
    }
}
