// three.js（MITライセンス）から使う部品だけを取り出し、web/vendor/three.js に1本でまとめる。版を上げたときに動かす。
import { build } from "esbuild";
import fs from "node:fs";
const NAMES = ["WebGLRenderer", "Scene", "Group", "PerspectiveCamera", "Mesh", "InstancedMesh", "BufferGeometry", "InstancedBufferGeometry", "BufferAttribute", "InstancedBufferAttribute", "MeshStandardMaterial", "MeshLambertMaterial", "MeshBasicMaterial", "MeshDepthMaterial", "ShaderMaterial",
  "DirectionalLight", "HemisphereLight", "DataTexture", "CanvasTexture", "TextureLoader", "PMREMGenerator", "SphereGeometry", "PlaneGeometry", "BoxGeometry", "CylinderGeometry", "IcosahedronGeometry", "CircleGeometry", "TorusGeometry", "Vector3", "Matrix4", "Quaternion", "Euler", "Color", "Fog",
  "RepeatWrapping", "ClampToEdgeWrapping", "SRGBColorSpace", "NoColorSpace", "LinearSRGBColorSpace", "HalfFloatType", "UnsignedByteType", "RedFormat", "RGFormat", "WebGLRenderTarget", "DepthTexture", "DataUtils", "NoToneMapping", "OrthographicCamera", "RingGeometry", "CapsuleGeometry", "ShapeGeometry", "Shape", "Vector2", "Vector4", "AdditiveBlending",  "FloatType", "RGBAFormat", "NearestFilter", "LinearFilter", "LinearMipmapLinearFilter", "ACESFilmicToneMapping", "PCFShadowMap", "RGBADepthPacking", "DoubleSide", "BackSide", "FrontSide", "DynamicDrawUsage"];
await build({ stdin: { contents: `export { ${NAMES.join(", ")} } from "three";`, resolveDir: process.cwd() }, bundle: true, minify: true, format: "esm", target: "es2022", legalComments: "inline", outfile: "web/vendor/three.js" });
fs.copyFileSync("node_modules/three/LICENSE", "web/vendor/three-LICENSE.txt");
console.log(`${Math.round(fs.statSync("web/vendor/three.js").size / 1024)}KB`);
