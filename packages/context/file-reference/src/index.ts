/**
 * File-reference discovery seam shared by host-backed user interfaces.
 *
 * @module @deepseek-ai/dsh-file-reference
 */

import { type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
// Type-only: pulls the optional `remoteAccess` service merge for the account-scope guard below.
import type {} from '@deepseek-ai/dsh-api-remote-access'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'

import type { FileReferenceCandidate } from './types.ts'

export { activeAtToken, formatFileMention } from './grammar.ts'
export type { ActiveAtToken, FileReferenceCandidate } from './types.ts'

/** Model guidance for path-only references selected by a user interface. */
export const FILE_REFERENCE_PROMPT = 'Tokens prefixed with @ are paths the user explicitly referenced. Relative paths resolve from the workspace root; absolute paths identify files or directories on the host. A trailing slash marks a directory: list it when its contents matter. Anything else is a file: use the read tool when its contents are needed, and do not claim to have inspected it before reading. @"..." quotes a path containing spaces.'

declare module '@deepseek-ai/cordis' {
  interface Context {
    fileReferences: FileReferenceService
  }
}

/**
 * Host capability for cancellable file-reference discovery. The seam owns the
 * `fileReferences` Remote namespace, so every provider exports it.
 */
export abstract class FileReferenceService extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'fileReferences')
  }

  /**
   * List file and directory candidates for one agent's working directory.
   * @param agent - target agent whose session cwd bounds discovery.
   * @param query - path text following `@` or `@"`.
   * @param signal - caller cancellation.
   * @returns deterministic path-only candidates.
   */
  abstract list(
    agent: Agent,
    query: string,
    signal: AbortSignal,
  ): Promise<FileReferenceCandidate[]>

  /**
   * Remote face of {@link FileReferenceService.list}, exported as `fileReferences/list`.
   * @param agent - target agent resolved from the Session identity on the wire.
   * @param query - path text following `@` or `@"`.
   * @param signal - caller cancellation.
   * @returns deterministic path-only candidates from the active provider.
   */
  @Remote('list')
  remoteList(
    agent: Agent,
    query: string,
    signal: AbortSignal,
  ): Promise<FileReferenceCandidate[]> {
    // Fail-closed Session admission for the dispatch's login account: owner
    // Peers carry no finer principal, so multi-tenant hosts scope them through
    // the account policy; headless dispatches (no account) and deployments
    // without a policy are unscoped. Synchronous by contract, so the guard
    // cannot reorder the microtasks this Remote answer's scheduling depends on.
    const access = this.ctx.get('remoteAccess')
    if (access !== undefined && !access.admitsSession(agent.id)) {
      throw new RemoteError('remote-access/denied', 'Session is not accessible to this account', {
        action: 'fileReferences/list',
        reason: 'account-scope',
      })
    }
    return this.list(agent, query, signal)
  }
}

export default FileReferenceService
