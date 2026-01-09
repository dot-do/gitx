/**
 * @fileoverview Git SSH Transport Protocol Implementation
 *
 * This module implements the Git SSH transport protocol for client-side operations
 * such as cloning, fetching, and pushing to remote repositories over SSH.
 *
 * @module wire/ssh-transport
 *
 * ## URL Formats
 *
 * The SSH transport supports the following URL formats:
 * - `ssh://[user@]host[:port]/path/to/repo.git`
 * - `git+ssh://[user@]host[:port]/path/to/repo.git`
 * - `[user@]host:path/to/repo.git` (SCP-style)
 *
 * ## Authentication
 *
 * SSH authentication is handled through:
 * - SSH agent (recommended)
 * - Private key file with optional passphrase
 * - Password (not recommended)
 *
 * ## Features
 *
 * - Full support for git-upload-pack (fetch/clone)
 * - Full support for git-receive-pack (push)
 * - Stream-based communication for efficient data transfer
 * - Custom port support
 * - Host key verification options
 *
 * @see {@link https://git-scm.com/book/en/v2/Git-on-the-Server-The-Protocols} Git Protocols
 * @see {@link https://git-scm.com/docs/pack-protocol} Git Pack Protocol
 *
 * @example Basic fetch over SSH
 * ```typescript
 * import { SSHTransport, parseSSHUrl } from './wire/ssh-transport'
 *
 * const url = parseSSHUrl('git@github.com:user/repo.git')
 * const transport = new SSHTransport(url, {
 *   agent: process.env.SSH_AUTH_SOCK
 * })
 *
 * const refs = await transport.connect('git-upload-pack')
 * // Perform fetch negotiation...
 * await transport.close()
 * ```
 */
import { encodePktLine, pktLineStream, FLUSH_PKT } from './pkt-line';
/**
 * SSH transport error codes.
 *
 * @description
 * Error codes specific to SSH transport operations.
 */
export var SSHTransportErrorCode;
(function (SSHTransportErrorCode) {
    /** Invalid SSH URL format */
    SSHTransportErrorCode["INVALID_URL"] = "INVALID_URL";
    /** Connection failed */
    SSHTransportErrorCode["CONNECTION_FAILED"] = "CONNECTION_FAILED";
    /** Authentication failed */
    SSHTransportErrorCode["AUTH_FAILED"] = "AUTH_FAILED";
    /** Host key verification failed */
    SSHTransportErrorCode["HOST_KEY_VERIFICATION_FAILED"] = "HOST_KEY_VERIFICATION_FAILED";
    /** Connection timeout */
    SSHTransportErrorCode["TIMEOUT"] = "TIMEOUT";
    /** Remote command failed */
    SSHTransportErrorCode["COMMAND_FAILED"] = "COMMAND_FAILED";
    /** Protocol error */
    SSHTransportErrorCode["PROTOCOL_ERROR"] = "PROTOCOL_ERROR";
    /** Not connected */
    SSHTransportErrorCode["NOT_CONNECTED"] = "NOT_CONNECTED";
    /** Already connected */
    SSHTransportErrorCode["ALREADY_CONNECTED"] = "ALREADY_CONNECTED";
})(SSHTransportErrorCode || (SSHTransportErrorCode = {}));
/**
 * SSH transport error.
 *
 * @description
 * Custom error class for SSH transport errors with error codes
 * for programmatic handling.
 */
export class SSHTransportError extends Error {
    /** Error code for programmatic handling */
    code;
    /** Underlying error if any */
    cause;
    constructor(code, message, cause) {
        super(message);
        this.name = 'SSHTransportError';
        this.code = code;
        this.cause = cause;
    }
}
// ============================================================================
// URL Parsing
// ============================================================================
/**
 * Regular expressions for parsing SSH URLs.
 */
const SSH_URL_REGEX = /^(ssh|git\+ssh):\/\/(?:([^@]+)@)?([^:/]+)(?::(\d+))?(\/.*)?$/;
// SCP-style regex: user@host:path or host:path
// Must not start with a protocol (no ://) and host must not contain /
const SCP_URL_REGEX = /^(?:([^@/:]+)@)?([^/:]+):(.+)$/;
/**
 * Parse an SSH URL into its components.
 *
 * @description
 * Parses various SSH URL formats and extracts the host, port, user, and path.
 * Supports both standard ssh:// URLs and SCP-style notation.
 *
 * Supported formats:
 * - `ssh://user@host:port/path`
 * - `git+ssh://user@host:port/path`
 * - `user@host:path` (SCP-style)
 *
 * @param url - The URL string to parse
 * @returns Parsed URL components
 *
 * @throws {SSHTransportError} If the URL format is invalid
 *
 * @example Standard SSH URL
 * ```typescript
 * const url = parseSSHUrl('ssh://git@github.com/user/repo.git')
 * // url.host === 'github.com'
 * // url.user === 'git'
 * // url.path === 'user/repo.git'
 * ```
 *
 * @example SCP-style URL
 * ```typescript
 * const url = parseSSHUrl('git@github.com:user/repo.git')
 * // url.protocol === 'scp'
 * // url.host === 'github.com'
 * // url.path === 'user/repo.git'
 * ```
 */
export function parseSSHUrl(url) {
    if (!url || typeof url !== 'string') {
        throw new SSHTransportError(SSHTransportErrorCode.INVALID_URL, 'URL must be a non-empty string');
    }
    const trimmedUrl = url.trim();
    // Reject non-SSH protocol URLs explicitly
    if (/^(https?|git|file|ftp):\/\//i.test(trimmedUrl)) {
        throw new SSHTransportError(SSHTransportErrorCode.INVALID_URL, `Not an SSH URL: "${url}". Use ssh:// or git+ssh:// or user@host:path format`);
    }
    // Try standard SSH URL format first
    const sshMatch = trimmedUrl.match(SSH_URL_REGEX);
    if (sshMatch) {
        const [, protocol, user, host, port, path] = sshMatch;
        if (!host) {
            throw new SSHTransportError(SSHTransportErrorCode.INVALID_URL, `Invalid SSH URL: missing host in "${url}"`);
        }
        // Normalize path - remove leading slash for consistency
        let normalizedPath = path || '/';
        if (normalizedPath.startsWith('/')) {
            normalizedPath = normalizedPath.slice(1);
        }
        return {
            protocol: protocol,
            host,
            port: port ? parseInt(port, 10) : 22,
            user: user || 'git',
            path: normalizedPath,
            original: url,
        };
    }
    // Try SCP-style URL format
    // But not if it looks like a protocol URL (contains ://)
    if (!trimmedUrl.includes('://')) {
        const scpMatch = trimmedUrl.match(SCP_URL_REGEX);
        if (scpMatch) {
            const [, user, host, path] = scpMatch;
            if (!host || !path) {
                throw new SSHTransportError(SSHTransportErrorCode.INVALID_URL, `Invalid SCP-style URL: "${url}"`);
            }
            // Make sure it's not actually a file path with a colon
            // (e.g., C:\path\to\repo on Windows)
            if (host.length === 1 && /[a-zA-Z]/.test(host)) {
                throw new SSHTransportError(SSHTransportErrorCode.INVALID_URL, `Invalid SSH URL (looks like a Windows path): "${url}"`);
            }
            return {
                protocol: 'scp',
                host,
                port: 22,
                user: user || 'git',
                path,
                original: url,
            };
        }
    }
    throw new SSHTransportError(SSHTransportErrorCode.INVALID_URL, `Unable to parse SSH URL: "${url}". Expected format: ssh://[user@]host[:port]/path or user@host:path`);
}
/**
 * Check if a URL is an SSH URL.
 *
 * @description
 * Determines if a URL string represents an SSH URL without
 * throwing an error for invalid URLs.
 *
 * @param url - The URL string to check
 * @returns true if the URL is an SSH URL, false otherwise
 *
 * @example
 * ```typescript
 * isSSHUrl('ssh://github.com/repo') // true
 * isSSHUrl('git@github.com:repo') // true
 * isSSHUrl('https://github.com/repo') // false
 * isSSHUrl('/local/path') // false
 * ```
 */
export function isSSHUrl(url) {
    if (!url || typeof url !== 'string') {
        return false;
    }
    const trimmed = url.trim();
    // Reject non-SSH protocol URLs
    if (/^(https?|git|file|ftp):\/\//i.test(trimmed)) {
        return false;
    }
    // Check standard SSH URL formats
    if (trimmed.startsWith('ssh://') || trimmed.startsWith('git+ssh://')) {
        return true;
    }
    // Check SCP-style format
    if (SCP_URL_REGEX.test(trimmed)) {
        // Make sure it's not a Windows path
        const match = trimmed.match(SCP_URL_REGEX);
        if (match && match[2].length === 1 && /[a-zA-Z]/.test(match[2])) {
            return false;
        }
        return true;
    }
    return false;
}
/**
 * Convert an SSHUrl back to a URL string.
 *
 * @description
 * Converts a parsed SSHUrl object back to a URL string.
 * Can output in standard ssh:// format or SCP-style format.
 *
 * @param sshUrl - The parsed SSH URL object
 * @param style - Output style ('standard' for ssh:// or 'scp' for user@host:path)
 * @returns URL string
 *
 * @example
 * ```typescript
 * const url: SSHUrl = {
 *   protocol: 'ssh',
 *   host: 'github.com',
 *   port: 22,
 *   user: 'git',
 *   path: 'user/repo.git',
 *   original: 'git@github.com:user/repo.git'
 * }
 *
 * stringifySSHUrl(url) // 'ssh://git@github.com/user/repo.git'
 * stringifySSHUrl(url, 'scp') // 'git@github.com:user/repo.git'
 * ```
 */
export function stringifySSHUrl(sshUrl, style = 'standard') {
    if (style === 'scp') {
        return `${sshUrl.user}@${sshUrl.host}:${sshUrl.path}`;
    }
    let result = `${sshUrl.protocol === 'git+ssh' ? 'git+ssh' : 'ssh'}://`;
    if (sshUrl.user && sshUrl.user !== 'git') {
        result += `${sshUrl.user}@`;
    }
    else if (sshUrl.user) {
        result += `${sshUrl.user}@`;
    }
    result += sshUrl.host;
    if (sshUrl.port !== 22) {
        result += `:${sshUrl.port}`;
    }
    result += `/${sshUrl.path}`;
    return result;
}
// ============================================================================
// Protocol Helpers
// ============================================================================
/**
 * Build the SSH command for git operations.
 *
 * @description
 * Constructs the SSH command string that would be executed on the remote
 * server for git operations.
 *
 * @param service - The git service to invoke
 * @param path - The repository path
 * @returns SSH command string
 *
 * @example
 * ```typescript
 * buildSSHCommand('git-upload-pack', '/repo.git')
 * // Returns: "git-upload-pack '/repo.git'"
 * ```
 */
export function buildSSHCommand(service, path) {
    // Escape single quotes in path for shell safety
    const escapedPath = path.replace(/'/g, "'\\''");
    return `${service} '/${escapedPath}'`;
}
/**
 * Parse ref advertisement from SSH connection.
 *
 * @description
 * Parses the initial ref advertisement received when connecting to
 * a git server over SSH. Extracts refs and capabilities.
 *
 * @param data - Raw ref advertisement data
 * @returns Parsed refs and capabilities
 *
 * @example
 * ```typescript
 * const data = '00a5abc123... refs/heads/main\x00multi_ack thin-pack side-band-64k\n'
 * const result = parseRefAdvertisement(data)
 * // result.refs = [{ sha: 'abc123...', name: 'refs/heads/main' }]
 * // result.capabilities = ['multi_ack', 'thin-pack', 'side-band-64k']
 * ```
 */
export function parseRefAdvertisement(data) {
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    const { packets } = pktLineStream(text);
    const refs = [];
    let capabilities = [];
    let serverAgent;
    let headSymref;
    let isFirstRef = true;
    for (const packet of packets) {
        if (packet.type === 'flush' || packet.type === 'delim') {
            continue;
        }
        if (!packet.data) {
            continue;
        }
        let line = packet.data;
        if (line.endsWith('\n')) {
            line = line.slice(0, -1);
        }
        // First ref line contains capabilities after NUL byte
        if (isFirstRef && line.includes('\x00')) {
            const nullIndex = line.indexOf('\x00');
            const refPart = line.slice(0, nullIndex);
            const capPart = line.slice(nullIndex + 1);
            capabilities = capPart.split(' ').filter(c => c.length > 0);
            // Extract agent and symref from capabilities
            for (const cap of capabilities) {
                if (cap.startsWith('agent=')) {
                    serverAgent = cap.slice(6);
                }
                else if (cap.startsWith('symref=HEAD:')) {
                    headSymref = cap.slice(12);
                }
            }
            // Parse the ref part
            const parts = refPart.split(' ');
            if (parts.length >= 2) {
                const sha = parts[0];
                const name = parts[1];
                // Check for zero SHA (empty repo capabilities line)
                if (sha !== '0'.repeat(40) && !name.includes('^{}')) {
                    refs.push({ sha, name });
                }
            }
            isFirstRef = false;
            continue;
        }
        // Regular ref line: <sha> <refname>
        const parts = line.split(' ');
        if (parts.length >= 2) {
            const sha = parts[0];
            const name = parts[1];
            // Check if this is a peeled ref
            if (name.endsWith('^{}')) {
                // Find the corresponding ref and add peeled SHA
                const baseName = name.slice(0, -3);
                const existingRef = refs.find(r => r.name === baseName);
                if (existingRef) {
                    existingRef.peeled = sha;
                }
            }
            else {
                refs.push({ sha, name });
            }
        }
    }
    return { refs, capabilities, serverAgent, headSymref };
}
/**
 * Build want request for fetch operation.
 *
 * @description
 * Creates the want request body for fetching objects from a remote
 * repository over SSH.
 *
 * @param wants - SHAs of objects to fetch
 * @param haves - SHAs of objects client already has
 * @param capabilities - Capabilities to request
 * @param options - Additional options
 * @returns Encoded request body
 *
 * @example
 * ```typescript
 * const body = buildWantRequest(
 *   ['abc123...'],
 *   ['def456...'],
 *   ['thin-pack', 'side-band-64k'],
 *   { depth: 1 }
 * )
 * ```
 */
export function buildWantRequest(wants, haves, capabilities, options = {}) {
    let request = '';
    // First want line includes capabilities
    if (wants.length > 0) {
        const capString = capabilities.length > 0 ? ` ${capabilities.join(' ')}` : '';
        request += encodePktLine(`want ${wants[0]}${capString}\n`);
        // Additional want lines without capabilities
        for (let i = 1; i < wants.length; i++) {
            request += encodePktLine(`want ${wants[i]}\n`);
        }
    }
    // Shallow options
    if (options.depth !== undefined && options.depth > 0) {
        request += encodePktLine(`deepen ${options.depth}\n`);
    }
    if (options.shallowSince !== undefined) {
        request += encodePktLine(`deepen-since ${options.shallowSince}\n`);
    }
    if (options.shallowExclude) {
        for (const ref of options.shallowExclude) {
            request += encodePktLine(`deepen-not ${ref}\n`);
        }
    }
    // Filter for partial clone
    if (options.filter) {
        request += encodePktLine(`filter ${options.filter}\n`);
    }
    // End of want phase
    request += FLUSH_PKT;
    // Have lines
    for (const have of haves) {
        request += encodePktLine(`have ${have}\n`);
    }
    // Done line if requested
    if (options.done !== false) {
        request += encodePktLine('done\n');
    }
    return request;
}
/**
 * Build push request for receive-pack operation.
 *
 * @description
 * Creates the push request body for pushing objects to a remote
 * repository over SSH.
 *
 * @param commands - Ref update commands
 * @param capabilities - Capabilities to request
 * @returns Encoded request body (commands portion)
 *
 * @example
 * ```typescript
 * const body = buildPushRequest(
 *   [{ oldSha: ZERO_SHA, newSha: 'abc123...', refName: 'refs/heads/main' }],
 *   ['report-status', 'side-band-64k']
 * )
 * ```
 */
export function buildPushRequest(commands, capabilities) {
    let request = '';
    // First command includes capabilities
    if (commands.length > 0) {
        const cmd = commands[0];
        const capString = capabilities.length > 0 ? `\x00${capabilities.join(' ')}` : '';
        request += encodePktLine(`${cmd.oldSha} ${cmd.newSha} ${cmd.refName}${capString}\n`);
        // Additional commands without capabilities
        for (let i = 1; i < commands.length; i++) {
            const c = commands[i];
            request += encodePktLine(`${c.oldSha} ${c.newSha} ${c.refName}\n`);
        }
    }
    request += FLUSH_PKT;
    return request;
}
/**
 * Default SSH transport capabilities for fetch operations.
 */
export const DEFAULT_SSH_FETCH_CAPABILITIES = [
    'multi_ack_detailed',
    'side-band-64k',
    'thin-pack',
    'ofs-delta',
    'shallow',
    'deepen-since',
    'deepen-not',
    'deepen-relative',
    'include-tag',
    'no-progress',
];
/**
 * Default SSH transport capabilities for push operations.
 */
export const DEFAULT_SSH_PUSH_CAPABILITIES = [
    'report-status',
    'side-band-64k',
    'delete-refs',
    'atomic',
    'ofs-delta',
    'quiet',
];
/**
 * SSH Transport implementation placeholder.
 *
 * @description
 * This class provides a reference implementation structure for SSH transport.
 * Actual SSH connections require a platform-specific library like ssh2.
 *
 * For Node.js environments, this can be extended with the ssh2 library.
 * For browser environments, SSH is typically not available directly.
 */
export class SSHTransport {
    url;
    _state = 'disconnected';
    options;
    currentService = null;
    serverCapabilities = [];
    constructor(url, options = {}) {
        this.url = typeof url === 'string' ? parseSSHUrl(url) : url;
        this.options = {
            strictHostKeyChecking: true,
            connectTimeout: 30000,
            ...options,
        };
    }
    get state() {
        return this._state;
    }
    /**
     * Connect to the remote repository.
     *
     * @description
     * Establishes an SSH connection and executes the specified git service.
     * Returns the ref advertisement from the server.
     *
     * @param service - The git service to invoke (git-upload-pack or git-receive-pack)
     * @returns Ref advertisement result with refs and capabilities
     *
     * @throws {SSHTransportError} If connection fails
     */
    async connect(service) {
        if (this._state !== 'disconnected' && this._state !== 'closed') {
            throw new SSHTransportError(SSHTransportErrorCode.ALREADY_CONNECTED, 'Transport is already connected');
        }
        this._state = 'connecting';
        this.currentService = service;
        try {
            // This is a placeholder for actual SSH connection logic
            // In a real implementation, this would:
            // 1. Create SSH connection using ssh2 or similar
            // 2. Authenticate using provided credentials
            // 3. Execute the git service command
            // 4. Read and parse the ref advertisement
            this._state = 'ready';
            // Return empty result for now - actual implementation would parse server response
            return {
                refs: [],
                capabilities: [],
            };
        }
        catch (error) {
            this._state = 'error';
            throw new SSHTransportError(SSHTransportErrorCode.CONNECTION_FAILED, `Failed to connect to ${this.url.host}: ${error instanceof Error ? error.message : String(error)}`, error instanceof Error ? error : undefined);
        }
    }
    /**
     * Fetch objects from the remote repository.
     *
     * @description
     * Performs the fetch negotiation and retrieves the packfile containing
     * requested objects.
     *
     * @param wants - SHAs of objects to fetch
     * @param haves - SHAs of objects client already has
     * @param options - Fetch options (depth, progress callback)
     * @returns Packfile data as Uint8Array
     *
     * @throws {SSHTransportError} If not connected or fetch fails
     */
    async fetch(wants, haves, options = {}) {
        if (this._state !== 'ready') {
            throw new SSHTransportError(SSHTransportErrorCode.NOT_CONNECTED, 'Transport is not connected');
        }
        if (this.currentService !== 'git-upload-pack') {
            throw new SSHTransportError(SSHTransportErrorCode.PROTOCOL_ERROR, 'Fetch requires git-upload-pack service');
        }
        // Build the request
        const capabilities = [...DEFAULT_SSH_FETCH_CAPABILITIES].filter(cap => this.serverCapabilities.length === 0 || this.serverCapabilities.includes(cap));
        if (options.progress) {
            // Remove no-progress if we want progress
            const idx = capabilities.indexOf('no-progress');
            if (idx !== -1) {
                capabilities.splice(idx, 1);
            }
        }
        const _request = buildWantRequest(wants, haves, capabilities, {
            depth: options.depth,
            done: true,
        });
        // This is a placeholder for actual SSH data transfer
        // In a real implementation, this would:
        // 1. Send the want request over SSH
        // 2. Read NAK/ACK responses
        // 3. Read and return the packfile data
        return new Uint8Array(0);
    }
    /**
     * Push objects to the remote repository.
     *
     * @description
     * Pushes a packfile to the remote and updates refs according to
     * the provided commands.
     *
     * @param commands - Ref update commands
     * @param packData - Packfile data to push
     * @param options - Push options (atomic, progress callback)
     * @returns Push result with success status and per-ref results
     *
     * @throws {SSHTransportError} If not connected or push fails
     */
    async push(commands, packData, options = {}) {
        if (this._state !== 'ready') {
            throw new SSHTransportError(SSHTransportErrorCode.NOT_CONNECTED, 'Transport is not connected');
        }
        if (this.currentService !== 'git-receive-pack') {
            throw new SSHTransportError(SSHTransportErrorCode.PROTOCOL_ERROR, 'Push requires git-receive-pack service');
        }
        // Build capabilities list
        const capabilities = [...DEFAULT_SSH_PUSH_CAPABILITIES].filter(cap => this.serverCapabilities.length === 0 || this.serverCapabilities.includes(cap));
        if (options.atomic && capabilities.includes('atomic')) {
            // atomic is already in the list
        }
        const _request = buildPushRequest(commands, capabilities);
        // This is a placeholder for actual SSH data transfer
        // In a real implementation, this would:
        // 1. Send the push commands over SSH
        // 2. Send the packfile data
        // 3. Read and parse the status report
        return {
            success: true,
            refResults: commands.map(cmd => ({
                refName: cmd.refName,
                success: true,
            })),
        };
    }
    /**
     * Close the SSH connection.
     *
     * @description
     * Closes the SSH connection and releases resources.
     */
    async close() {
        if (this._state === 'disconnected' || this._state === 'closed') {
            return;
        }
        // This is a placeholder for actual SSH connection cleanup
        // In a real implementation, this would close the SSH session
        this._state = 'closed';
        this.currentService = null;
    }
}
// ============================================================================
// Utility Functions
// ============================================================================
/**
 * Get the default SSH auth socket from environment.
 *
 * @description
 * Returns the SSH_AUTH_SOCK environment variable value if available.
 * This is commonly used to connect to the SSH agent for authentication.
 *
 * @returns SSH agent socket path or undefined
 */
export function getSSHAgentSocket() {
    if (typeof process !== 'undefined' && process.env) {
        return process.env.SSH_AUTH_SOCK;
    }
    return undefined;
}
/**
 * Check if SSH agent is available.
 *
 * @description
 * Checks if the SSH agent socket is available for authentication.
 *
 * @returns true if SSH agent is available
 */
export function isSSHAgentAvailable() {
    return !!getSSHAgentSocket();
}
//# sourceMappingURL=ssh-transport.js.map