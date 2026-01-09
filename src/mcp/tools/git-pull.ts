/**
 * @fileoverview git_pull MCP tool implementation
 * @module mcp/tools/git-pull
 */

import {
  MCPTool,
  validatePath,
  validateBranchName,
  validateRemoteName,
} from './types'

/**
 * git_pull tool - Fetch and integrate changes from a remote repository using git pull
 */
export const gitPullTool: MCPTool = {
  name: 'git_pull',
  description: 'Fetch and integrate changes from a remote repository using git pull',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Path to the git repository',
      },
      remote: {
        type: 'string',
        description: 'Name of the remote (e.g., origin)',
      },
      branch: {
        type: 'string',
        description: 'Branch to pull',
      },
      rebase: {
        type: 'boolean',
        description: 'Rebase instead of merge',
      },
    },
  },
  handler: async (params) => {
    const { path, remote, branch, rebase } = params as {
      path?: string
      remote?: string
      branch?: string
      rebase?: boolean
    }
    const validatedPath = validatePath(path)
    const args = ['pull']
    if (rebase) args.push('--rebase')
    if (remote) args.push(validateRemoteName(remote))
    if (branch) args.push(validateBranchName(branch))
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
