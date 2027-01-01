#!/usr/bin/env node
/**
 * @fileoverview create-gitx CLI
 *
 * Scaffolding tool for creating new GitX projects.
 * Run via: npx create-gitx [project-name]
 *
 * Options:
 *   --yes, -y     Skip prompts and use defaults
 *   --template    Template to use (basic or full)
 *   --no-git      Don't initialize git repository
 *
 * @module create-gitx
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { input, confirm, select } from '@inquirer/prompts';
// Get the directory where this script is located (for templates)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const TEMPLATES_DIR = join(__dirname, 'templates');
// Parse command line arguments
function parseArgs(args) {
    const result = {
        projectName: undefined,
        yes: false,
        template: undefined,
        noGit: false,
        help: false,
    };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === '--help' || arg === '-h') {
            result.help = true;
        }
        else if (arg === '--yes' || arg === '-y') {
            result.yes = true;
        }
        else if (arg === '--template' && args[i + 1]) {
            result.template = args[++i];
        }
        else if (arg.startsWith('--template=')) {
            result.template = arg.slice('--template='.length);
        }
        else if (arg === '--no-git') {
            result.noGit = true;
        }
        else if (!arg.startsWith('-') && !result.projectName) {
            result.projectName = arg;
        }
    }
    return result;
}
/**
 * Print help message
 */
function printHelp() {
    console.log(`
  ${colors.bold}${colors.cyan}create-gitx${colors.reset} - Scaffolding tool for GitX projects

  ${colors.bold}Usage:${colors.reset}
    npx create-gitx [project-name] [options]

  ${colors.bold}Options:${colors.reset}
    -y, --yes           Skip prompts and use defaults
    --template <name>   Template to use: basic (default) or full
    --no-git            Don't initialize git repository
    -h, --help          Show this help message

  ${colors.bold}Templates:${colors.reset}
    ${colors.cyan}basic${colors.reset}  Minimal GitX worker with health check and routing
    ${colors.cyan}full${colors.reset}   Includes webhooks, authentication middleware

  ${colors.bold}Examples:${colors.reset}
    ${colors.dim}# Interactive mode${colors.reset}
    npx create-gitx my-project

    ${colors.dim}# Non-interactive with defaults${colors.reset}
    npx create-gitx my-project --yes

    ${colors.dim}# Use full template${colors.reset}
    npx create-gitx my-project --yes --template=full

  ${colors.bold}Documentation:${colors.reset}
    https://github.com/dot-do/gitx
`);
}
// Colors for terminal output
const colors = {
    reset: '\x1b[0m',
    bold: '\x1b[1m',
    green: '\x1b[32m',
    cyan: '\x1b[36m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    dim: '\x1b[2m',
};
function log(message) {
    console.log(message);
}
function success(message) {
    console.log(`${colors.green}${colors.bold}${message}${colors.reset}`);
}
function info(message) {
    console.log(`${colors.cyan}${message}${colors.reset}`);
}
function warn(message) {
    console.log(`${colors.yellow}${message}${colors.reset}`);
}
function error(message) {
    console.error(`${colors.red}${message}${colors.reset}`);
}
function dim(message) {
    console.log(`${colors.dim}${message}${colors.reset}`);
}
/**
 * Copy a directory recursively
 */
function copyDir(src, dest, replacements) {
    mkdirSync(dest, { recursive: true });
    const entries = readdirSync(src);
    for (const entry of entries) {
        const srcPath = join(src, entry);
        const destPath = join(dest, entry);
        const stat = statSync(srcPath);
        if (stat.isDirectory()) {
            copyDir(srcPath, destPath, replacements);
        }
        else {
            // Read file and apply replacements
            let content = readFileSync(srcPath, 'utf-8');
            for (const [key, value] of Object.entries(replacements)) {
                content = content.replaceAll(`{{${key}}}`, value);
            }
            writeFileSync(destPath, content);
        }
    }
}
/**
 * Main CLI function
 */
async function main() {
    log('');
    log(`${colors.bold}${colors.cyan}  create-gitx${colors.reset}`);
    log(`${colors.dim}  Scaffolding tool for GitX projects${colors.reset}`);
    log('');
    // Parse command line arguments
    const args = process.argv.slice(2);
    const parsedArgs = parseArgs(args);
    // Show help and exit
    if (parsedArgs.help) {
        printHelp();
        process.exit(0);
    }
    const isNonInteractive = parsedArgs.yes;
    let projectName;
    if (isNonInteractive) {
        // In non-interactive mode, use provided name or current directory name
        projectName = parsedArgs.projectName ?? basename(process.cwd());
        if (!/^[a-z0-9-_]+$/i.test(projectName)) {
            error('Project name can only contain letters, numbers, hyphens, and underscores');
            process.exit(1);
        }
    }
    else {
        // Prompt for project configuration
        projectName = await input({
            message: 'Project name:',
            default: parsedArgs.projectName ?? basename(process.cwd()),
            validate: (value) => {
                if (!value.trim())
                    return 'Project name is required';
                if (!/^[a-z0-9-_]+$/i.test(value)) {
                    return 'Project name can only contain letters, numbers, hyphens, and underscores';
                }
                return true;
            },
        });
    }
    const projectDir = parsedArgs.projectName ? join(process.cwd(), projectName) : process.cwd();
    // Check if directory exists and is not empty
    if (existsSync(projectDir)) {
        const files = readdirSync(projectDir);
        const isEmpty = files.length === 0 || (files.length === 1 && files[0] === '.git');
        if (!isEmpty && projectDir !== process.cwd()) {
            if (isNonInteractive) {
                warn(`Directory "${projectName}" is not empty. Continuing anyway...`);
            }
            else {
                const shouldContinue = await confirm({
                    message: `Directory "${projectName}" is not empty. Continue anyway?`,
                    default: false,
                });
                if (!shouldContinue) {
                    log('Aborted.');
                    process.exit(0);
                }
            }
        }
    }
    // R2 bucket configuration
    let r2Objects;
    let r2Packs;
    let r2Analytics;
    if (isNonInteractive) {
        r2Objects = `${projectName}-objects`;
        r2Packs = `${projectName}-packs`;
        r2Analytics = `${projectName}-analytics`;
    }
    else {
        r2Objects = await input({
            message: 'R2 bucket for large objects:',
            default: `${projectName}-objects`,
        });
        r2Packs = await input({
            message: 'R2 bucket for pack files:',
            default: `${projectName}-packs`,
        });
        r2Analytics = await input({
            message: 'R2 bucket for analytics/parquet:',
            default: `${projectName}-analytics`,
        });
    }
    // Template selection
    let template;
    if (isNonInteractive) {
        template = parsedArgs.template ?? 'basic';
        if (template !== 'basic' && template !== 'full') {
            error(`Invalid template "${template}". Use "basic" or "full".`);
            process.exit(1);
        }
    }
    else {
        template = await select({
            message: 'Project template:',
            choices: [
                { name: 'Basic - Minimal GitX worker', value: 'basic' },
                { name: 'Full - With webhooks and auth', value: 'full' },
            ],
            default: 'basic',
        });
    }
    // Git initialization
    let initGit;
    if (isNonInteractive) {
        initGit = !parsedArgs.noGit;
    }
    else {
        initGit = await confirm({
            message: 'Initialize git repository?',
            default: true,
        });
    }
    // Create project directory
    log('');
    info(`Creating project in ${projectDir}...`);
    mkdirSync(projectDir, { recursive: true });
    // Template replacements
    const replacements = {
        PROJECT_NAME: projectName,
        R2_OBJECTS: r2Objects,
        R2_PACKS: r2Packs,
        R2_ANALYTICS: r2Analytics,
    };
    // Copy template files
    const templateDir = join(TEMPLATES_DIR, template);
    if (existsSync(templateDir)) {
        copyDir(templateDir, projectDir, replacements);
    }
    else {
        // Fallback to basic template if the selected one doesn't exist
        warn(`Template "${template}" not found, using basic template`);
        copyDir(join(TEMPLATES_DIR, 'basic'), projectDir, replacements);
    }
    // Initialize git if requested
    if (initGit) {
        try {
            execSync('git init', { cwd: projectDir, stdio: 'pipe' });
            info('Initialized git repository');
        }
        catch {
            warn('Failed to initialize git repository');
        }
    }
    // Print success message and next steps
    log('');
    success('Project created successfully!');
    log('');
    log('Next steps:');
    log('');
    if (projectDir !== process.cwd()) {
        dim(`  cd ${projectName}`);
    }
    dim('  npm install          # or pnpm install');
    dim('  npm run dev          # Start local development');
    dim('  npm run deploy       # Deploy to Cloudflare');
    log('');
    log('Before deploying, make sure to:');
    log('');
    dim(`  1. Create R2 buckets in Cloudflare dashboard:`);
    dim(`     - ${r2Objects}`);
    dim(`     - ${r2Packs}`);
    dim(`     - ${r2Analytics}`);
    dim('');
    dim('  2. Set any required secrets:');
    dim('     wrangler secret put GITHUB_WEBHOOK_SECRET');
    log('');
    log(`Documentation: ${colors.cyan}https://github.com/dot-do/gitx${colors.reset}`);
    log('');
}
// Run the CLI
main().catch((err) => {
    error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
});
