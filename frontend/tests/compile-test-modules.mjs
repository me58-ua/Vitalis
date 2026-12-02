import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function compileTestModules(suite, modules, transform = source => source) {
  const output = path.join(root, 'test-results', suite);
  for (const name of [...modules, 'i18n/language', 'i18n/english']) {
    const source = transform(await readFile(path.join(root, 'src', name + '.ts'), 'utf8'));
    const compiled = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
    }).outputText.replace(/(from\s+['"])(\.[^'"]+)(['"])/g, '$1$2.js$3');
    const target = path.join(output, name + '.js');
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, compiled);
  }
  return name => pathToFileURL(path.join(output, name + '.js')).href;
}
