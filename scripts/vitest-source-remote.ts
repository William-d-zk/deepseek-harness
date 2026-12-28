/** Source-derived Remote contributions for Vitest suites that exercise plugin-owned mounts. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { WorkspaceAnalyzer } from '../packages/typert/generator/src/compiler/analyzer.ts'
import { FaceModelEmitter } from '../packages/typert/generator/src/emit/emitter.ts'

/**
 * Resolve one package's Remote contribution from its Host sources, without reading or writing build output.
 * @param root - workspace root containing the Host aggregate tsconfig.
 * @param packageName - Host package whose Remote methods the tests mount.
 * @returns a Vite plugin caching the generated module for one test run; invalid or artifact-dependent sources fail loading.
 */
export function sourceRemotePlugin(root: string, packageName: string) {
  const specifier = `${packageName}/remote`
  // A real file inside the workspace node_modules tree: the assembled-client
  // suites import the connection client through a @vite-ignore dynamic import
  // whose leg can land on a native Node import under parallel load, and a
  // purely virtual id is unresolvable there. A real .mjs path resolves
  // identically from the module runner and from native Node, and its bare
  // imports walk the same workspace node_modules chain.
  const generatedDir = join(root, 'node_modules', '.dsh-source-remote')
  // No percent-encoding: an encoded slash (%2F) is an invalid Node module
  // specifier, and the native import leg must accept this path verbatim.
  const moduleId = `${generatedDir}/${packageName.replace(/[^A-Za-z0-9._-]/g, '_')}.remote.mjs`
  let code: string | undefined
  const relativize = (fromDirectory: string, toRoot: string): string => {
    const path = relative(fromDirectory, toRoot)
    return path === '' ? '.' : path
  }
  const generate = (): string => {
    const model = new WorkspaceAnalyzer({
      root, packages: [packageName], faces: ['host'], checkDiagnostics: false, rejectBuildOutputs: true,
    }).analyze()
    const face = model.faces.find(candidate => candidate.face === 'host')
    const remote = face === undefined ? undefined : new FaceModelEmitter(face).emit(packageName).remote
    if (remote === undefined) throw new Error(`vitest source Remote: ${packageName} has no Host Remote contribution`)
    mkdirSync(generatedDir, { recursive: true })
    // The generated module imports the protocol runtime by package name; the
    // workspace package is not linked at the root node_modules level, so the
    // native import leg cannot resolve it there. Rewrite it to the package's
    // built runtime module by a relative path, which the module runner and a
    // native Node import both load directly. Built output is a declared
    // dependency here: this plugin only serves suites that run against a
    // built workspace (the same premise as the lib/ remote-client aliases).
    const relative = join(relativize(generatedDir, root), 'packages', 'typert', 'protocol', 'lib', 'types', 'remote-info.js')
    writeFileSync(moduleId, remote.js.replace(
      "'@deepseek-ai/dsh-typert-protocol/remote-info'",
      JSON.stringify(relative),
    ))
    return remote.js
  }
  return {
    name: `dsh-source-remote:${packageName}`,
    enforce: 'pre' as const,
    resolveId(source: string) {
      if (source !== specifier) return undefined
      // Materialize the generated module on disk right away: the native
      // dynamic-import leg loads this path without ever reaching `load`.
      if (code === undefined) code = generate()
      return moduleId
    },
    load(id: string) {
      if (id !== moduleId) return
      if (code === undefined) code = generate()
      return code
    },
  }
}
