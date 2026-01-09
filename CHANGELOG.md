# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.3] - 2026-01-05

### Added
- MCP 'do' tool for sandboxed code execution using V8 isolates
- Miniflare/workerd integration for secure sandbox evaluation

### Fixed
- Security fixes for wire protocol path validation
- MCP sandbox security improvements
- Schema alignment fixes

### Changed
- Refactored sandbox to use Miniflare/workerd for V8 isolate sandboxing
- Performance optimizations (Rabin hash, LRU cache, streaming SHA-1)

## [0.0.2] - 2026-01-05

### Added
- Complete gitx CLI with interactive UI
- Commands: status, diff, log, blame, commit, branch, review, web
- @opentui/react integration for terminal UI
- Shiki syntax highlighting for diffs

### Changed
- Documentation rewritten with real content

## [0.0.1] - 2026-01-05

### Added
- Initial release
- Complete Git reimplementation for Cloudflare Workers
- Pack file support (v2/v3) with delta compression
- Smart HTTP wire protocol (fetch/push)
- MCP tools integration for AI-assisted git operations
- Tiered storage (hot/warm/cold) with automatic promotion
- R2 pack storage backend
- Object store with SQLite backend
- Ref management (branches, tags)
- Git operations (commit, merge, blame, tree-diff)
- Full test suite with 3500+ tests
