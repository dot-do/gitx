#!/usr/bin/env node
/**
 * @fileoverview CLI Entry Point for gitx
 *
 * This module provides the main command-line interface for gitx, a git-compatible
 * version control system. It handles argument parsing, command routing, and
 * provides the foundation for all CLI subcommands.
 *
 * @module cli/index
 *
 * @example
 * // Create and run CLI programmatically
 * import { createCLI, runCLI } from './cli'
 *
 * const cli = createCLI({ name: 'gitx', version: '1.0.0' })
 * cli.registerCommand('status', statusHandler)
 * await cli.run(['status', '--short'])
 *
 * @example
 * // Parse arguments without running
 * import { parseArgs } from './cli'
 *
 * const parsed = parseArgs(['status', '--short', '--branch'])
 * console.log(parsed.command) // 'status'
 * console.log(parsed.options) // { short: true, branch: true }
 */
/**
 * Options for configuring CLI behavior.
 *
 * @description Allows customization of CLI execution including working directory,
 * and output streams for testing or embedding scenarios.
 *
 * @property cwd - Working directory for command execution. Defaults to process.cwd().
 * @property stdout - Custom function for standard output. Defaults to console.log.
 * @property stderr - Custom function for error output. Defaults to console.error.
 *
 * @example
 * const options: CLIOptions = {
 *   cwd: '/path/to/repo',
 *   stdout: (msg) => output.push(msg),
 *   stderr: (msg) => errors.push(msg)
 * }
 */
export interface CLIOptions {
    /** Working directory for command execution */
    cwd?: string;
    /** Custom function for standard output */
    stdout?: (msg: string) => void;
    /** Custom function for error output */
    stderr?: (msg: string) => void;
}
/**
 * Result returned from CLI command execution.
 *
 * @description Contains the exit code, executed command name, and any error
 * that occurred during execution. Used to determine success/failure of CLI operations.
 *
 * @property exitCode - Exit code (0 for success, non-zero for failure)
 * @property command - The command that was executed, if any
 * @property error - Error object if command failed
 *
 * @example
 * const result = await cli.run(['status'])
 * if (result.exitCode !== 0) {
 *   console.error(`Command ${result.command} failed:`, result.error?.message)
 * }
 */
export interface CLIResult {
    /** Exit code (0 for success, non-zero for failure) */
    exitCode: number;
    /** The command that was executed, if any */
    command?: string;
    /** Error object if command failed */
    error?: Error;
}
/**
 * Parsed command-line arguments structure.
 *
 * @description Contains the parsed representation of CLI arguments including
 * the command name, positional arguments, options/flags, and working directory.
 *
 * @property command - The subcommand to execute (e.g., 'status', 'diff')
 * @property args - Positional arguments after the command
 * @property options - Key-value pairs of parsed options/flags
 * @property rawArgs - Arguments after '--' separator (passed through unchanged)
 * @property cwd - Working directory for command execution
 *
 * @example
 * // Parsing 'gitx status --short file.txt'
 * const parsed: ParsedArgs = {
 *   command: 'status',
 *   args: ['file.txt'],
 *   options: { short: true },
 *   rawArgs: [],
 *   cwd: '/path/to/repo'
 * }
 */
export interface ParsedArgs {
    /** The subcommand to execute (e.g., 'status', 'diff') */
    command?: string;
    /** Positional arguments after the command */
    args: string[];
    /** Key-value pairs of parsed options/flags */
    options: CLIOptionFlags;
    /** Arguments after '--' separator (passed through unchanged) */
    rawArgs: string[];
    /** Working directory for command execution */
    cwd: string;
}
/**
 * Context object passed to command handlers.
 *
 * @description Provides command handlers with all necessary context including
 * the working directory, arguments, options, and I/O functions.
 *
 * @property cwd - Current working directory for the command
 * @property args - Positional arguments passed to the command
 * @property options - Parsed options/flags for the command
 * @property rawArgs - Raw arguments after '--' separator
 * @property stdout - Function to write to standard output
 * @property stderr - Function to write to standard error
 *
 * @example
 * async function statusHandler(ctx: CommandContext): Promise<void> {
 *   const { cwd, options, stdout } = ctx
 *   const status = await getStatus(cwd)
 *   if (options.short) {
 *     stdout(formatShort(status))
 *   } else {
 *     stdout(formatLong(status))
 *   }
 * }
 */
export interface CommandContext {
    /** Current working directory for the command */
    cwd: string;
    /** Positional arguments passed to the command */
    args: string[];
    /** Parsed options/flags for the command */
    options: CLIOptionFlags;
    /** Raw arguments after '--' separator */
    rawArgs: string[];
    /** Function to write to standard output */
    stdout: (msg: string) => void;
    /** Function to write to standard error */
    stderr: (msg: string) => void;
}
/**
 * Function type for command handlers.
 *
 * @description Command handlers receive a CommandContext and may return
 * void or a Promise for async operations. Errors should be thrown
 * to indicate failure.
 *
 * @param ctx - The command context with args, options, and I/O
 * @returns void or Promise<void>
 *
 * @example
 * const myHandler: CommandHandler = async (ctx) => {
 *   ctx.stdout('Hello from command!')
 * }
 */
type CommandHandler = (ctx: CommandContext) => void | Promise<void>;
/**
 * Common CLI option flags used across commands.
 * This type allows direct property access for known options while still
 * allowing dynamic access to other options via bracket notation.
 *
 * Note: Properties that are used across multiple commands are listed once
 * with a union type that covers all their uses.
 */
export interface CLIOptionFlags {
    help?: boolean;
    h?: boolean;
    version?: boolean;
    verbose?: boolean | number;
    v?: boolean | number;
    quiet?: boolean;
    q?: boolean;
    dryRun?: boolean;
    'dry-run'?: boolean;
    n?: boolean | string | number;
    force?: boolean;
    f?: boolean;
    all?: boolean;
    A?: boolean;
    branch?: string | boolean;
    cached?: boolean;
    stat?: boolean;
    summary?: boolean;
    format?: string;
    date?: string;
    author?: string;
    sparse?: boolean;
    reverse?: boolean | string;
    'first-parent'?: boolean;
    e?: boolean;
    squash?: boolean | string;
    pathspecFromFile?: string;
    'pathspec-from-file'?: string;
    pathspecFileNul?: boolean;
    'pathspec-file-nul'?: boolean;
    recurseSubmodules?: boolean | 'on-demand';
    'recurse-submodules'?: boolean | 'on-demand';
    noRecurseSubmodules?: boolean;
    'no-recurse-submodules'?: boolean;
    overwriteIgnore?: boolean;
    'overwrite-ignore'?: boolean;
    noOverwriteIgnore?: boolean;
    'no-overwrite-ignore'?: boolean;
    detach?: boolean;
    move?: boolean;
    list?: boolean;
    prune?: boolean;
    keep?: boolean;
    update?: boolean;
    depth?: number;
    jobs?: number;
    createReflog?: boolean;
    'create-reflog'?: boolean;
    short?: boolean;
    s?: boolean;
    porcelain?: boolean;
    b?: boolean;
    long?: boolean;
    showStash?: boolean;
    z?: boolean;
    u?: 'no' | 'normal' | 'all' | boolean;
    ignored?: boolean | 'traditional' | 'no' | 'matching';
    ignoreSubmodules?: 'all' | 'dirty' | 'untracked' | 'none' | boolean;
    'ignore-submodules'?: 'all' | 'dirty' | 'untracked' | 'none' | boolean;
    staged?: boolean;
    numstat?: boolean;
    shortstat?: boolean;
    nameOnly?: boolean;
    'name-only'?: boolean;
    nameStatus?: boolean;
    'name-status'?: boolean;
    noPatch?: boolean;
    'no-patch'?: boolean;
    raw?: boolean;
    check?: boolean;
    patch?: boolean;
    p?: boolean;
    unified?: number;
    U?: number;
    color?: boolean | 'always' | 'never' | 'auto';
    noColor?: boolean;
    'no-color'?: boolean;
    wordDiff?: boolean | 'color' | 'plain' | 'porcelain' | 'none';
    'word-diff'?: boolean | 'color' | 'plain' | 'porcelain' | 'none';
    wordDiffRegex?: string;
    'word-diff-regex'?: string;
    colorWords?: boolean | string;
    'color-words'?: boolean | string;
    abbrev?: number;
    fullIndex?: boolean;
    'full-index'?: boolean;
    binary?: boolean;
    findRenames?: boolean | number;
    M?: boolean | number;
    findCopies?: boolean | number;
    C?: boolean | number;
    noRenames?: boolean;
    'no-renames'?: boolean;
    renameLimit?: number;
    'rename-limit'?: number;
    diffFilter?: string;
    'diff-filter'?: string;
    textconv?: boolean;
    noTextconv?: boolean;
    'no-textconv'?: boolean;
    extDiff?: boolean;
    noExtDiff?: boolean;
    'no-ext-diff'?: boolean;
    ignoreSpaceChange?: boolean;
    'ignore-space-change'?: boolean;
    ignoreAllSpace?: boolean;
    'ignore-all-space'?: boolean;
    ignoreBlankLines?: boolean;
    'ignore-blank-lines'?: boolean;
    w?: boolean;
    ignoreCrAtEol?: boolean;
    'ignore-cr-at-eol'?: boolean;
    interHunkContext?: number;
    'inter-hunk-context'?: number;
    functionContext?: boolean;
    'function-context'?: boolean;
    dirstat?: boolean | string;
    R?: boolean;
    'src-prefix'?: string;
    'dst-prefix'?: string;
    'no-prefix'?: boolean;
    relative?: boolean | string;
    textConv?: boolean;
    'text-conv'?: boolean;
    noIndex?: boolean;
    'no-index'?: boolean;
    exitCode?: boolean;
    'exit-code'?: boolean;
    histogram?: boolean;
    patience?: boolean;
    minimal?: boolean;
    oneline?: boolean;
    graph?: boolean;
    decorate?: boolean | 'short' | 'full' | 'auto' | 'no';
    noDecorate?: boolean;
    'no-decorate'?: boolean;
    decorateRefs?: string;
    'decorate-refs'?: string;
    decorateRefsExclude?: string;
    'decorate-refs-exclude'?: string;
    source?: boolean;
    'log-size'?: boolean;
    'use-mailmap'?: boolean;
    'full-diff'?: boolean;
    parents?: boolean;
    children?: boolean;
    leftRight?: boolean;
    'left-right'?: boolean;
    pretty?: string;
    abbrevCommit?: boolean;
    'abbrev-commit'?: boolean;
    noAbbrevCommit?: boolean;
    'no-abbrev-commit'?: boolean;
    'relative-date'?: boolean;
    walk?: boolean;
    noWalk?: boolean;
    'no-walk'?: boolean;
    doWalk?: boolean;
    'do-walk'?: boolean;
    committer?: string;
    grepReflog?: string;
    'grep-reflog'?: string;
    grep?: string;
    'all-match'?: boolean;
    invert?: boolean;
    'invert-grep'?: boolean;
    i?: boolean;
    regexpIgnoreCase?: boolean;
    'regexp-ignore-case'?: boolean;
    basicRegexp?: boolean;
    'basic-regexp'?: boolean;
    extendedRegexp?: boolean;
    'extended-regexp'?: boolean;
    E?: boolean;
    fixedStrings?: boolean;
    'fixed-strings'?: boolean;
    F?: boolean;
    perlRegexp?: boolean;
    'perl-regexp'?: boolean;
    P?: boolean;
    removeEmpty?: boolean;
    'remove-empty'?: boolean;
    merges?: boolean;
    noMerges?: boolean;
    'no-merges'?: boolean;
    minParents?: number;
    'min-parents'?: number;
    maxParents?: number;
    'max-parents'?: number;
    first?: boolean;
    firstParent?: boolean;
    notIn?: string;
    'not'?: string;
    since?: string;
    after?: string;
    until?: string;
    before?: string;
    follow?: boolean;
    full?: boolean;
    'full-history'?: boolean;
    simplifyMerges?: boolean;
    'simplify-merges'?: boolean;
    ancestryPath?: boolean;
    'ancestry-path'?: boolean;
    bisect?: boolean;
    'cherry-mark'?: boolean;
    'cherry-pick'?: boolean;
    cherry?: boolean;
    'left-only'?: boolean;
    'right-only'?: boolean;
    'topo-order'?: boolean;
    'date-order'?: boolean;
    'author-date-order'?: boolean;
    skip?: number;
    max?: number;
    'max-count'?: number;
    diff?: boolean;
    showSignature?: boolean;
    'show-signature'?: boolean;
    'no-show-signature'?: boolean;
    L?: string;
    l?: boolean;
    t?: boolean;
    showEmail?: boolean;
    'show-email'?: boolean;
    showName?: boolean;
    'show-name'?: boolean;
    showNumber?: boolean;
    'show-number'?: boolean;
    showStats?: boolean;
    'show-stats'?: boolean;
    c?: boolean;
    incremental?: boolean;
    lineRange?: string;
    S?: string;
    root?: boolean;
    reverseBlame?: string;
    'score-debug'?: boolean;
    'show-score'?: boolean;
    'contents'?: string;
    'ignore-rev'?: string;
    'ignore-revs-file'?: string;
    'color-lines'?: boolean;
    'color-by-age'?: boolean;
    m?: string | boolean;
    message?: string | boolean;
    a?: boolean;
    amend?: boolean;
    noEdit?: boolean;
    'no-edit'?: boolean;
    allowEmpty?: boolean;
    'allow-empty'?: boolean;
    allowEmptyMessage?: boolean;
    'allow-empty-message'?: boolean;
    signoff?: boolean;
    noVerify?: boolean;
    'no-verify'?: boolean;
    edit?: boolean;
    cleanup?: 'strip' | 'whitespace' | 'verbatim' | 'scissors' | 'default';
    status?: boolean;
    noStatus?: boolean;
    'no-status'?: boolean;
    gpgSign?: boolean | string;
    'gpg-sign'?: boolean | string;
    noGpgSign?: boolean;
    'no-gpg-sign'?: boolean;
    fixup?: string;
    resetAuthor?: boolean;
    'reset-author'?: boolean;
    trailer?: string | string[];
    file?: string;
    template?: string;
    include?: boolean;
    only?: boolean;
    untracked?: boolean;
    'untracked-files'?: 'no' | 'normal' | 'all' | boolean;
    d?: boolean;
    D?: boolean;
    'set-upstream-to'?: string;
    'unset-upstream'?: boolean;
    copy?: boolean;
    merged?: boolean | string;
    'no-merged'?: boolean | string;
    contains?: string;
    'no-contains'?: string;
    points?: string;
    'points-at'?: string;
    sort?: string;
    remotes?: boolean;
    r?: boolean;
    vv?: boolean;
    track?: boolean | string;
    noTrack?: boolean;
    'no-track'?: boolean;
    setUpstream?: boolean;
    'set-upstream'?: boolean;
    create?: boolean;
    editDescription?: boolean;
    'edit-description'?: boolean;
    showCurrent?: boolean;
    'show-current'?: boolean;
    B?: boolean;
    guess?: boolean;
    'no-guess'?: boolean;
    noGuess?: boolean;
    orphan?: string;
    ours?: boolean;
    theirs?: boolean;
    merge?: boolean;
    conflict?: 'merge' | 'diff3' | 'zdiff3';
    overlay?: boolean;
    noOverlay?: boolean;
    'no-overlay'?: boolean;
    ignoreSkipWorktreeBits?: boolean;
    'ignore-skip-worktree-bits'?: boolean;
    noProgress?: boolean;
    'no-progress'?: boolean;
    progress?: boolean;
    noCommit?: boolean;
    'no-commit'?: boolean;
    noSquash?: boolean;
    'no-squash'?: boolean;
    noFf?: boolean;
    'no-ff'?: boolean;
    ffOnly?: boolean;
    'ff-only'?: boolean;
    ff?: boolean;
    strategy?: string;
    X?: string;
    strategyOption?: string;
    'strategy-option'?: string;
    verifySignatures?: boolean;
    'verify-signatures'?: boolean;
    noVerifySignatures?: boolean;
    'no-verify-signatures'?: boolean;
    noStat?: boolean;
    'no-stat'?: boolean;
    autoStash?: boolean;
    'autostash'?: boolean;
    noAutoStash?: boolean;
    'no-autostash'?: boolean;
    allowUnrelatedHistories?: boolean;
    'allow-unrelated-histories'?: boolean;
    rerereAutoupdate?: boolean;
    'rerere-autoupdate'?: boolean;
    noRerereAutoupdate?: boolean;
    'no-rerere-autoupdate'?: boolean;
    abort?: boolean;
    continue?: boolean;
    quit?: boolean;
    into?: string;
    soft?: boolean;
    mixed?: boolean;
    hard?: boolean;
    pruneTags?: boolean;
    'prune-tags'?: boolean;
    tags?: boolean;
    'no-tags'?: boolean;
    noTags?: boolean;
    refmap?: string;
    j?: number;
    shallow?: boolean;
    deepen?: number;
    'shallow-since'?: string;
    'shallow-exclude'?: string;
    unshallow?: boolean;
    'update-shallow'?: boolean;
    'negotiation-tip'?: string;
    refetch?: boolean;
    'upload-pack'?: string;
    atomic?: boolean;
    'update-head-ok'?: boolean;
    'write-fetch-head'?: boolean;
    'no-write-fetch-head'?: boolean;
    forceWithLease?: boolean | string;
    'force-with-lease'?: boolean | string;
    'no-force-with-lease'?: boolean;
    showForcedUpdates?: boolean;
    'show-forced-updates'?: boolean;
    noShowForcedUpdates?: boolean;
    'no-show-forced-updates'?: boolean;
    'ipv4'?: boolean;
    '4'?: boolean;
    'ipv6'?: boolean;
    '6'?: boolean;
    serverOption?: string | string[];
    'server-option'?: string | string[];
    intentToAdd?: boolean;
    'intent-to-add'?: boolean;
    N?: boolean;
    refresh?: boolean;
    ignoreErrors?: boolean;
    'ignore-errors'?: boolean;
    ignoreMissing?: boolean;
    'ignore-missing'?: boolean;
    renormalize?: boolean;
    chmod?: '+x' | '-x';
    interactive?: boolean;
    web?: boolean;
    open?: boolean;
    keepIndex?: boolean;
    'keep-index'?: boolean;
    noKeepIndex?: boolean;
    'no-keep-index'?: boolean;
    includeUntracked?: boolean;
    'include-untracked'?: boolean;
    onlyUntracked?: boolean;
    'only-untracked'?: boolean;
    index?: boolean;
    expire?: string;
    expireUnreachable?: string;
    'expire-unreachable'?: string;
    rewrite?: boolean;
    updateRef?: boolean;
    'update-ref'?: boolean;
    stale?: boolean;
    noDeref?: boolean;
    'no-deref'?: boolean;
    checkoutInfo?: boolean;
    'checkout-info'?: boolean;
    lock?: boolean;
    reason?: string;
    unlock?: boolean;
    add?: boolean;
    remove?: boolean;
    repair?: boolean;
    init?: boolean;
    deinit?: boolean;
    set?: boolean;
    'set-branch'?: string;
    'set-url'?: string;
    sync?: boolean;
    absorbGitDirs?: boolean;
    'absorb-git-dirs'?: boolean;
    recursive?: boolean;
    reference?: string;
    dissociate?: boolean;
    recommend?: boolean;
    'recommend-shallow'?: boolean;
    noRecommendShallow?: boolean;
    'no-recommend-shallow'?: boolean;
    single?: boolean;
    'single-branch'?: boolean;
    noSingleBranch?: boolean;
    'no-single-branch'?: boolean;
    filterSubmodules?: boolean;
    'filter-submodules'?: boolean;
    default?: string;
    name?: string;
    files?: boolean;
    'summary-limit'?: number;
    ignoreOther?: boolean;
    'ignore-other'?: boolean;
    ignoreRemoval?: boolean;
    'ignore-removal'?: boolean;
    'no-ignore-removal'?: boolean;
    noWarnEmbeddedRepo?: boolean;
    'no-warn-embedded-repo'?: boolean;
    [key: string]: unknown;
}
/** Available subcommands for the CLI */
declare const SUBCOMMANDS: readonly ["status", "diff", "difftool", "log", "blame", "commit", "branch", "checkout", "merge", "review", "web", "reset", "fetch", "push", "pack-refs", "reflog", "worktree", "submodule", "stash", "add", "sparse-checkout"];
/** Type for valid subcommand names - exported for external use */
export type Subcommand = typeof SUBCOMMANDS[number];
/**
 * Main CLI class for gitx command-line interface.
 *
 * @description Provides command registration, argument parsing, help generation,
 * and command execution. Supports custom output streams for testing.
 *
 * @example
 * const cli = new CLI({ name: 'gitx', version: '1.0.0' })
 * cli.registerCommand('status', statusHandler)
 * const result = await cli.run(['status', '--short'])
 *
 * @example
 * // With custom output streams for testing
 * const output: string[] = []
 * const cli = new CLI({
 *   stdout: (msg) => output.push(msg),
 *   stderr: (msg) => output.push(`ERROR: ${msg}`)
 * })
 */
export declare class CLI {
    /** The name of the CLI tool */
    name: string;
    /** The version of the CLI tool */
    version: string;
    /** Registered command handlers */
    private handlers;
    /** Function for standard output */
    private stdout;
    /** Function for error output */
    private stderr;
    /**
     * Creates a new CLI instance.
     *
     * @description Initializes the CLI with optional name, version, and I/O functions.
     * Defaults are provided for all options.
     *
     * @param options - Configuration options
     * @param options.name - CLI name (default: 'gitx')
     * @param options.version - CLI version (default: '0.0.1')
     * @param options.stdout - Standard output function (default: console.log)
     * @param options.stderr - Error output function (default: console.error)
     *
     * @example
     * const cli = new CLI({ name: 'my-tool', version: '2.0.0' })
     */
    constructor(options?: {
        name?: string;
        version?: string;
        stdout?: (msg: string) => void;
        stderr?: (msg: string) => void;
    });
    /**
     * Registers a command handler for a subcommand.
     *
     * @description Associates a handler function with a command name. The handler
     * will be invoked when that command is executed.
     *
     * @param name - The command name (e.g., 'status', 'diff')
     * @param handler - The function to handle the command
     *
     * @example
     * cli.registerCommand('status', async (ctx) => {
     *   const status = await getStatus(ctx.cwd)
     *   ctx.stdout(formatStatus(status))
     * })
     */
    registerCommand(name: string, handler: CommandHandler): void;
    /**
     * Runs the CLI with the provided arguments.
     *
     * @description Parses arguments, handles help/version flags, validates commands,
     * and executes the appropriate handler. Returns a result object with exit code.
     *
     * @param args - Command-line arguments (excluding 'node' and script name)
     * @param options - Run options
     * @param options.skipCwdCheck - Skip validation of --cwd directory existence
     * @returns Promise<CLIResult> with exitCode, command, and potential error
     *
     * @throws Never throws directly - errors are captured in CLIResult.error
     *
     * @example
     * const result = await cli.run(['status', '--short'])
     * if (result.exitCode === 0) {
     *   console.log('Success!')
     * } else {
     *   console.error('Failed:', result.error?.message)
     * }
     *
     * @example
     * // Skip cwd validation for testing
     * const result = await cli.run(['status'], { skipCwdCheck: true })
     */
    run(args: string[], options?: {
        skipCwdCheck?: boolean;
    }): Promise<CLIResult>;
    /**
     * Generates the main help text for the CLI.
     *
     * @description Creates formatted help output showing available commands,
     * options, and usage information.
     *
     * @returns Formatted help string
     */
    private getHelp;
    /**
     * Generates help text for a specific subcommand.
     *
     * @description Creates formatted help output for a specific command
     * including its description and usage pattern.
     *
     * @param command - The command name to get help for
     * @returns Formatted help string for the command
     */
    private getSubcommandHelp;
    /**
     * Suggests a command based on a misspelled input.
     *
     * @description Uses Levenshtein distance to find the closest matching
     * command when the user enters an unknown command. Only suggests
     * commands within a distance of 3 edits.
     *
     * @param input - The misspelled command input
     * @returns The suggested command name, or null if no close match
     */
    private suggestCommand;
}
/**
 * Creates a new CLI instance with the provided options.
 *
 * @description Factory function for creating CLI instances. Provides a
 * convenient way to instantiate the CLI with custom configuration.
 *
 * @param options - Configuration options for the CLI
 * @param options.name - CLI name (default: 'gitx')
 * @param options.version - CLI version (default: '0.0.1')
 * @param options.stdout - Standard output function (default: console.log)
 * @param options.stderr - Error output function (default: console.error)
 * @returns A new CLI instance
 *
 * @example
 * const cli = createCLI({ name: 'my-git', version: '1.0.0' })
 * cli.registerCommand('status', statusHandler)
 * await cli.run(['status'])
 *
 * @example
 * // For testing with captured output
 * const output: string[] = []
 * const cli = createCLI({
 *   stdout: (msg) => output.push(msg)
 * })
 */
export declare function createCLI(options?: {
    name?: string;
    version?: string;
    stdout?: (msg: string) => void;
    stderr?: (msg: string) => void;
}): CLI;
/**
 * Parses command-line arguments into a structured format.
 *
 * @description Uses the cac library to parse arguments, extracting the command,
 * positional arguments, options/flags, and handling special cases like --cwd
 * and the '--' separator for raw arguments.
 *
 * @param args - Array of command-line arguments (excluding 'node' and script name)
 * @returns ParsedArgs object with command, args, options, rawArgs, and cwd
 *
 * @example
 * const parsed = parseArgs(['status', '--short', '--branch'])
 * // Returns: {
 * //   command: 'status',
 * //   args: [],
 * //   options: { short: true, branch: true },
 * //   rawArgs: [],
 * //   cwd: process.cwd()
 * // }
 *
 * @example
 * const parsed = parseArgs(['--cwd', '/repo', 'diff', '--staged'])
 * // Returns: {
 * //   command: 'diff',
 * //   args: [],
 * //   options: { staged: true, cwd: '/repo' },
 * //   rawArgs: [],
 * //   cwd: '/repo'
 * // }
 *
 * @example
 * // With raw args after '--'
 * const parsed = parseArgs(['commit', '-m', 'msg', '--', 'file.txt'])
 * // Returns: {
 * //   command: 'commit',
 * //   args: [],
 * //   options: { m: 'msg' },
 * //   rawArgs: ['file.txt'],
 * //   cwd: process.cwd()
 * // }
 */
export declare function parseArgs(args: string[]): ParsedArgs;
/**
 * Convenience function to create a CLI and run it with the provided arguments.
 *
 * @description Creates a new CLI instance with the provided options and
 * immediately runs it with the given arguments. Useful for simple one-off
 * CLI executions.
 *
 * @param args - Command-line arguments to run
 * @param options - CLI options including output streams
 * @returns Promise<CLIResult> with exitCode, command, and potential error
 *
 * @example
 * const result = await runCLI(['status', '--short'])
 * console.log(result.exitCode) // 0 or 1
 *
 * @example
 * // With custom output handling
 * const output: string[] = []
 * const result = await runCLI(['status'], {
 *   stdout: (msg) => output.push(msg),
 *   stderr: (msg) => console.error(msg)
 * })
 */
export declare function runCLI(args: string[], options?: CLIOptions): Promise<CLIResult>;
export {};
//# sourceMappingURL=index.d.ts.map