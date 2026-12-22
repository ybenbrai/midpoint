// Renders the shaders to public/art. Usage: npm run art [name ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { IMAGES } from './shaders.mjs';

mkdirSync('public/art', { recursive: true });
const only = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
let failed = false;
for (const image of IMAGES.filter((i) => !only.length || only.includes(i.name))) {
  const result = await page.evaluate(async ({ shader, size: [w, h], variant }) => {
    const S = 2; // supersample, then shrink for clean edges
    const canvas = new OffscreenCanvas(w * S, h * S);
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true });
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0,1);}'], [gl.FRAGMENT_SHADER, shader]]) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return { error: gl.getShaderInfoLog(s) };
      gl.attachShader(program, s);
    }
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, w * S, h * S);
    gl.uniform2f(gl.getUniformLocation(program, 'res'), w * S, h * S);
    gl.uniform1f(gl.getUniformLocation(program, 'variant'), variant);
    // Draw in strips so no single GPU job runs too long.
    gl.enable(gl.SCISSOR_TEST);
    for (let y = 0; y < h * S; y += 200) { gl.scissor(0, y, w * S, 200); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish(); }
    const out = new OffscreenCanvas(w, h); const g = out.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, w, h);
    const bytes = new Uint8Array(await (await out.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { data: btoa(s) };
  }, image);
  if (result.error) { failed = true; console.log(image.name, result.error); continue; }
  const data = Buffer.from(result.data, 'base64');
  writeFileSync(`public/art/${image.name}.webp`, data);
  console.log(`${image.name} ${(data.length / 1024).toFixed(0)} KB`);
}
await browser.close();
process.exit(failed ? 1 : 0);
