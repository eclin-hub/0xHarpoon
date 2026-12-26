# Bibliothèques tierces

Copiées dans le dépôt, versions figées, aucune requête vers un CDN. Empreintes npm vérifiées le 26/12/2026.

| Fichier | Paquet | Licence | Empreinte du paquet npm |
| --- | --- | --- | --- |
| `gsap.min.js`, `ScrollTrigger.min.js` | gsap 3.15.1 | [Standard « no charge »](https://gsap.com/standard-license) de GreenSock, pas MIT | `sha512-63yjWRFWj3QRP1UOuD8kcidCcy3nxb1mMRpwHr/xJRvPfm9GtWOXFAYUiL0ro1fgPq2nY53LR+98pAgy9BumBg==` |
| `three.min.js` | three 0.188.0 (r188) | MIT, voir `three.LICENSE.txt` | `sha512-GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg==` |

`three.min.js` n'est chargé que par la vitrine, après le texte. Le paquet npm ne fournit plus de version minifiée : c'est un extrait des classes utilisées, fait avec esbuild 0.28.2.

```
// entry.js
export { WebGLRenderer, Scene, PerspectiveCamera, Mesh, Points, LineSegments, BufferGeometry, BufferAttribute, ShaderMaterial, Color, Vector2, Vector3, Vector4, Float32BufferAttribute, Group, InstancedMesh, Object3D, MeshStandardMaterial, MeshBasicMaterial, PMREMGenerator, PlaneGeometry, ExtrudeGeometry, LatheGeometry, CylinderGeometry, TorusGeometry, OctahedronGeometry, CatmullRomCurve3, TubeGeometry, IcosahedronGeometry, Shape, FogExp2, HemisphereLight, DirectionalLight, PointLight, DoubleSide, AdditiveBlending, SRGBColorSpace, ACESFilmicToneMapping, ShapeGeometry, TextureLoader, CanvasTexture, RepeatWrapping } from "three";
```

`esbuild entry.js --bundle --minify --format=esm --target=es2021 --legal-comments=none --outfile=three.min.js`
