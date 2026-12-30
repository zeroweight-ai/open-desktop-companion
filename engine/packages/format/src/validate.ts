import type { Binding, ModelJson } from './types';

export interface ValidationIssue {
  path: string;
  message: string;
}

/**
 * Structural + referential validation. The JSON Schema in `schema/model.schema.json`
 * covers shapes for other tools; this also checks cross-references and keyform grids.
 */
export function validateModel(m: ModelJson): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (path: string, message: string) => issues.push({ path, message });

  if (!m.meta?.formatVersion) err('meta.formatVersion', 'missing');
  else if (m.meta.formatVersion.split('.')[0] !== '0') err('meta.formatVersion', `unsupported major version ${m.meta.formatVersion}`);
  if (!(m.meta?.canvas?.width > 0 && m.meta?.canvas?.height > 0)) err('meta.canvas', 'width/height must be > 0');

  const params = new Map(m.parameters.map((p) => [p.id, p]));
  const deformers = new Map(m.deformers.map((d) => [d.id, d]));
  const parts = new Map(m.parts.map((p) => [p.id, p]));
  if (params.size !== m.parameters.length) err('parameters', 'duplicate ids');
  if (deformers.size !== m.deformers.length) err('deformers', 'duplicate ids');
  if (parts.size !== m.parts.length) err('parts', 'duplicate ids');

  m.parameters.forEach((p, i) => {
    if (!(p.min <= p.default && p.default <= p.max)) err(`parameters[${i}]`, `${p.id}: default outside [min,max]`);
  });

  m.deformers.forEach((d, i) => {
    if (d.parent !== null && !deformers.has(d.parent)) err(`deformers[${i}].parent`, `unknown deformer ${d.parent}`);
    if (d.type === 'warp') {
      const [c, r] = d.gridSize;
      if (!(c >= 1 && r >= 1)) err(`deformers[${i}].gridSize`, 'must be >= 1');
      if (!(d.rect[2] > 0 && d.rect[3] > 0)) err(`deformers[${i}].rect`, 'empty rect');
    }
    // cycle check
    const seen = new Set<string>();
    let cur: string | null = d.id;
    while (cur !== null) {
      if (seen.has(cur)) { err(`deformers[${i}]`, `parent cycle at ${cur}`); break; }
      seen.add(cur);
      cur = deformers.get(cur)?.parent ?? null;
    }
  });

  m.parts.forEach((p, i) => {
    const at = `parts[${i}]`;
    if (p.parent !== null && !deformers.has(p.parent)) err(`${at}.parent`, `unknown deformer ${p.parent}`);
    if (!m.textures[p.texture.atlas]) err(`${at}.texture.atlas`, 'unknown atlas');
    const nv = p.mesh.vertices.length / 2;
    if (p.mesh.vertices.length % 2) err(`${at}.mesh.vertices`, 'odd length');
    if (p.mesh.uvs.length !== p.mesh.vertices.length) err(`${at}.mesh.uvs`, 'length must match vertices');
    if (p.mesh.triangles.length % 3) err(`${at}.mesh.triangles`, 'length must be a multiple of 3');
    if (p.mesh.triangles.some((t) => t < 0 || t >= nv)) err(`${at}.mesh.triangles`, 'index out of range');
    if (p.mesh.boundaryCount > nv) err(`${at}.mesh.boundaryCount`, 'exceeds vertex count');
    for (const mk of p.maskedBy) if (!parts.has(mk)) err(`${at}.maskedBy`, `unknown part ${mk}`);
  });

  m.bindings.forEach((b, i) => validateBinding(b, `bindings[${i}]`, m, params, err));

  m.physics.forEach((ph, i) => {
    for (const inp of ph.inputs) if (!params.has(inp.parameterId)) err(`physics[${i}].inputs`, `unknown parameter ${inp.parameterId}`);
    for (const o of ph.outputs ?? []) if (!params.has(o.parameterId)) err(`physics[${i}].outputs`, `unknown parameter ${o.parameterId}`);
    if (ph.particles && ph.particles.length < 2) err(`physics[${i}].particles`, 'needs an anchor and at least one particle');
  });

  m.drawOrderKeys.forEach((k, i) => {
    if (!params.has(k.parameterId)) err(`drawOrderKeys[${i}]`, `unknown parameter ${k.parameterId}`);
    for (const id of Object.keys(k.orderOverrides)) if (!parts.has(id)) err(`drawOrderKeys[${i}]`, `unknown part ${id}`);
  });

  return issues;
}

function validateBinding(
  b: Binding,
  at: string,
  m: ModelJson,
  params: Map<string, unknown>,
  err: (path: string, message: string) => void,
) {
  for (const p of b.parameterIds) if (!params.has(p)) err(`${at}.parameterIds`, `unknown parameter ${p}`);
  const n = b.parameterIds.length;
  if (n < 1 || n > 2) err(`${at}.parameterIds`, 'must have 1 or 2 parameters');
  const axes = Array.from({ length: n }, (_, k) => new Set(b.keyforms.map((kf) => kf.values[k])).size);
  const expected = axes.reduce((a, c) => a * c, 1);
  if (expected !== b.keyforms.length) err(`${at}.keyforms`, `keyforms do not form a full grid (${b.keyforms.length} vs ${expected})`);

  let expectedDelta = -1;
  if (b.target.kind === 'part') {
    const part = m.parts.find((p) => p.id === b.target.id);
    if (!part) err(`${at}.target`, `unknown part ${b.target.id}`);
    else expectedDelta = part.mesh.vertices.length;
  } else {
    const d = m.deformers.find((x) => x.id === b.target.id);
    if (!d) err(`${at}.target`, `unknown deformer ${b.target.id}`);
    else if (d.type === 'warp') expectedDelta = (d.gridSize[0] + 1) * (d.gridSize[1] + 1) * 2;
  }
  b.keyforms.forEach((kf, j) => {
    if (kf.values.length !== n) err(`${at}.keyforms[${j}].values`, `expected ${n} values`);
    if (kf.delta && expectedDelta >= 0 && kf.delta.length !== expectedDelta)
      err(`${at}.keyforms[${j}].delta`, `expected ${expectedDelta} numbers, got ${kf.delta.length}`);
  });
}
