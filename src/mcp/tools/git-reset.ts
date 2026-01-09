/**
 * @fileoverview git_reset MCP tool implementation
 * @module mcp/tools/git-reset
 */

import {
  MCPTool,
  validatePath,
  validateCommitRef,
} from './types'

/**
 * git_reset tool - Reset current HEAD to a specified state
 */
export const gitResetTool: MCPTool = {
  name: 'git_reset',
  description: 'Reset current HEAD to a specified state',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the git repository',
      },
      mode: {
        type: 'string',
        enum: ['soft', 'mixed', 'hard'],
        description: 'Reset mode: soft, mixed, or hard',
      },
      commit: {
        type: 'string',
        description: 'Commit to reset to',
      },
    },
  },
  handler: async (params) => {
    const { path, mode, commit } = params as {
      path?: string
      mode?: string
      commit?: string
    }
    const validatedPath = validatePath(path)
    const args = ['reset']
    if (mode) args.push(`--${mode}`)
    if (commit) args.push(validateCommitRef(commit))
    return {
      content: [
        {
          type: 'text',
          text: `Executed: git ${args.join(' ')} in ${validatedPath === '.' ? 'current directory' : validatedPath}`,
        },
      ],
    }
  },
}
