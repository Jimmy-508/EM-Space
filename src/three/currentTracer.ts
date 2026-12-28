import * as THREE from 'three';

/**
 * Low-cost "追蹤電流路徑" tracer: a single glowing sphere that travels along a
 * pre-built CatmullRom curve (battery '+' -> load -> battery '-').
 * The curve is built once per scene rebuild; per frame we only sample
 * `curve.getPoint(progress)` and copy it into the mesh — no geometry rebuilds.
 */
export class CurrentTracer {
  readonly mesh: THREE.Mesh;
  curve: THREE.CatmullRomCurve3 | null = null;
  progress = 0;

  constructor(colorHex: number, radius = 0.13) {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 16, 16),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: colorHex,
        emissiveIntensity: 0.85,
      })
    );
    this.mesh.visible = false;
  }

  /** Points must be in conventional-current flow order ('+' terminal first). */
  setPath(points: THREE.Vector3[], tension = 0.12) {
    this.curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', tension);
  }

  /** Advance along the curve; hides the orb whenever tracing is not active. */
  tick(dtSec: number, enabled: boolean, speed = 0.22) {
    if (enabled && this.curve) {
      // Wrap into [0, 1): a negative dt step must never push progress below 0
      // (CatmullRomCurve3.getPoint throws for negative t).
      this.progress = (((this.progress + dtSec * speed) % 1) + 1) % 1;
      this.mesh.position.copy(this.curve.getPoint(this.progress));
      this.mesh.visible = true;
    } else {
      this.mesh.visible = false;
    }
  }
}
