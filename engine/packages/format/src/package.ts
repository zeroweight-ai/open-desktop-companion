import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { FORMAT_VERSION, type ModelJson } from './types';
import { validateModel } from './validate';

/** An unpacked .oac file: the model plus raw file bytes (textures, source, thumbnail). */
export interface OacPackage {
  model: ModelJson;
  files: Record<string, Uint8Array>;
}

export class OacFormatError extends Error {
  constructor(message: string, readonly issues: { path: string; message: string }[] = []) {
    super(message);
  }
}

export function readOac(bytes: Uint8Array, opts: { validate?: boolean } = {}): OacPackage {
  const entries = unzipSync(bytes);
  const json = entries['model.json'];
  if (!json) throw new OacFormatError('model.json missing from package');
  const model = migrate(JSON.parse(strFromU8(json)) as ModelJson);
  if (opts.validate !== false) {
    const issues = validateModel(model);
    if (issues.length) throw new OacFormatError(`invalid model: ${issues[0].path}: ${issues[0].message}`, issues);
  }
  for (const t of model.textures) {
    if (!entries[t.path]) throw new OacFormatError(`texture ${t.path} missing from package`);
  }
  const files = { ...entries };
  delete files['model.json'];
  return { model, files };
}

export function writeOac(pkg: OacPackage): Uint8Array {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
  files['model.json'] = strToU8(JSON.stringify(pkg.model));
  for (const [path, data] of Object.entries(pkg.files)) {
    // PNGs are already compressed; store them as-is.
    files[path] = path.endsWith('.png') ? [data, { level: 0 }] : data;
  }
  return zipSync(files, { level: 6 });
}

/** Upgrade older format versions in place. v0.1 is the first version, so nothing to do yet. */
export function migrate(model: ModelJson): ModelJson {
  if (!model.meta.formatVersion) model.meta.formatVersion = FORMAT_VERSION;
  model.physics ??= [];
  model.drawOrderKeys ??= [];
  model.bindings ??= [];
  return model;
}
