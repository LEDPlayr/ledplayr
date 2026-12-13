import { Matrix4, Quaternion, Vector3 } from "three";

/** The eigenvector with the largest eigenvalue, using Jacobi's method */
function largestEigenvector(matrix: number[][]): number[] {
  const a = matrix.map((row) => [...row]);
  const n = a.length;
  const v = a.map((_, i) => a.map((_, j): number => (i === j ? 1 : 0)));

  for (let sweep = 0; sweep < 20; sweep++) {
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const angle = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        for (let k = 0; k < n; k++) {
          [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]];
        }
        for (let k = 0; k < n; k++) {
          [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]];
          [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]];
        }
      }
    }
  }
  const values = a.map((row, i) => row[i]);
  const best = values.indexOf(Math.max(...values));
  return v.map((row) => row[best]);
}

function centre(points: number[][]): Vector3 {
  const total = new Vector3();
  for (const [x, y, z] of points) total.add(new Vector3(x, y, z));
  return total.divideScalar(points.length);
}

/**
 * The move and turn that puts each point in `from` as close as possible to the
 * one with the same index in `to`. This is Horn's method.
 */
export function align(from: number[][], to: number[][]): Matrix4 {
  const a = centre(from);
  const b = centre(to);
  const s = [0, 1, 2].map(() => [0, 0, 0]);
  from.forEach((p, i) => {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) {
        s[j][k] += (p[j] - a.getComponent(j)) * (to[i][k] - b.getComponent(k));
      }
    }
  });

  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = s;
  const [w, x, y, z] = largestEigenvector([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ]);
  const rotation = new Quaternion(x, y, z, w).normalize();
  const position = b.sub(a.applyQuaternion(rotation));
  return new Matrix4().compose(position, rotation, new Vector3(1, 1, 1));
}

/** Solve `m x = y`, or `undefined` if there isn't one answer */
function solve(m: number[][], y: number[]): number[] | undefined {
  const rows = m.map((row, i) => [...row, y[i]]);
  const n = rows.length;
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(rows[r][i]) > Math.abs(rows[pivot][i])) pivot = r;
    }
    if (!(Math.abs(rows[pivot][i]) > 1e-14)) return undefined;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = rows[r][i] / rows[i][i];
      for (let c = i; c <= n; c++) rows[r][c] -= factor * rows[i][c];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

const sumOfSquares = (values: number[]) => values.reduce((total, v) => total + v * v, 0);

/** Find the inputs that bring every output closest to zero, starting from a good
 * guess. This is the Levenberg-Marquardt method. */
export function minimise(
  f: (inputs: number[]) => number[],
  guess: number[],
  steps: number,
): { inputs: number[]; error: number } {
  const DELTA = 1e-4;
  let inputs = guess;
  let outputs = f(inputs);
  let error = sumOfSquares(outputs);
  let damping = 1e-2;

  for (let step = 0; step < steps; step++) {
    const slopes = inputs.map((v, i) =>
      f(inputs.with(i, v + DELTA)).map((o, j) => (o - outputs[j]) / DELTA),
    );
    const downhill = slopes.map((s) => -s.reduce((total, v, j) => total + v * outputs[j], 0));
    const curve = slopes.map((a) =>
      slopes.map((b) => a.reduce((total, v, j) => total + v * b[j], 0)),
    );

    let improvement = 0;
    while (improvement <= 0 && damping < 1e6) {
      const damped = curve.map((row, i) => row.with(i, row[i] * (1 + damping) + 1e-9));
      const change = solve(damped, downhill);
      const next = change && inputs.map((v, i) => v + change[i]);
      const nextOutputs = next && f(next);
      const nextError = nextOutputs ? sumOfSquares(nextOutputs) : Infinity;
      if (next && nextOutputs && nextError < error) {
        improvement = (error - nextError) / error;
        [inputs, outputs, error] = [next, nextOutputs, nextError];
        damping /= 5;
      } else {
        damping *= 5;
      }
    }
    if (improvement < 1e-4) break;
  }
  return { inputs, error };
}
