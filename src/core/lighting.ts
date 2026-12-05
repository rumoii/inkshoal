// Orthographic camera on +Z; screen Y points down. The light is above and to the left.
function lambert(nx: number, ny: number, nz: number): number {
  return .16 + .84 * Math.max(0, (-3 * nx - 4 * ny + 5 * nz) / Math.sqrt(50));
}

export function sphere(px: number, py: number, r: number, rotY: number): number {
  if (r <= 0) return 0;
  const x = px / r, y = py / r, d = 1 - x * x - y * y;
  if (d < 0) return 0;
  const z = Math.sqrt(d), c = Math.cos(rotY), s = Math.sin(rotY);
  return lambert(c * x + s * z, y, c * z - s * x);
}

export function torus(px: number, py: number, R: number, r: number, rotX: number, rotY: number): number {
  const bound = R + r, chord = bound * bound - px * px - py * py;
  if (R <= 0 || r <= 0 || chord < 0) return 0;
  const front = Math.sqrt(chord), epsilon = bound * .0005;
  const cx = Math.cos(rotX), sx = Math.sin(rotX), cy = Math.cos(rotY), sy = Math.sin(rotY);
  // Inverse-rotate the ray into a torus with its ring in the local XY plane.
  const ox = cy * px, oy = cx * py + sx * sy * px, oz = -sx * py + cx * sy * px;
  for (let step = 0, z = front; step < 64 && z >= -front; step++) {
    const x = ox - sy * z, y = oy + sx * cy * z, h = oz + cx * cy * z;
    const radial = Math.sqrt(x * x + y * y), q = radial - R;
    const tube = Math.sqrt(q * q + h * h), distance = tube - r;
    if (distance <= epsilon) {
      const scale = radial > 0 && tube > 0 ? q / (radial * tube) : 0;
      const nx = x * scale, ny = y * scale, nz = tube > 0 ? h / tube : 0;
      const tiltedZ = sx * ny + cx * nz;
      return lambert(cy * nx + sy * tiltedZ, cx * ny - sx * nz, cy * tiltedZ - sy * nx);
    }
    z -= distance;
  }
  return 0;
}
