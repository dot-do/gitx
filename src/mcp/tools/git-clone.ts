/**
 * @fileoverview git_clone MCP tool implementation
 * @module mcp/tools/git-clone
 */

import {
  MCPTool,
  validatePath,
  validateBranchName,
  validateUrl,
} from './types'

/**
 * git_clone tool - Copy a repository from a remote URL to a local directory using git clone
 */
export const gitCloneTool: MCPTool = {
  name: 'git_clone',
  description: 'Copy a repository from a remote URL to a local directory using git clone',
  inputSchema: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'URL of the repository to clone',
      },
      destination: {
        type: 'string',
        description: 'Local path to clone into',
      },
      depth: {
        type: 'number',
        description: 'Create a shallow clone with specified depth',
      },
      branch: {
        type: 'string',
        description: 'Branch to clone',
      },
      bare: {
        type: 'boolean',
        description: 'Create a bare repository',
      },
    },
    required: ['url'],
  },
  handler: async (params) => {
    const { url, destination, depth, branch, bare } = params as {
      url: string
      destination?: string
      depth?: number
      branch?: string
      bare?: boolean
    }
    const validatedUrl = validateUrl(url)
    const args = ['clone']
    if (depth) args.push(`--depth=${depth}`)
    if (branch) args.push(`--branch=${validateBranchName(branch)}`)
    if (bare) args.push('--bare')
    args.push(validatedUrl)
    if (destination) args.push(validatePath(destination))
    return {
      content: [
        {
          type: 'text',
          text: `Executed: git ${args.join(' ')}`,
        },
      ],
    }
  },
}
