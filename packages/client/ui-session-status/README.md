---
kind: package-reference
description: "Session reading reminders held in Host memory and shared over the sessionStatus Remote namespace."
---

# @deepseek-ai/dsh-client-ui-session-status

English | [中文](README.zh.md)

## Summary

This package tracks read positions and manual unread marks for Sessions in the Web Host. Subscribers receive an access-filtered baseline and subsequent changes. Reading records are shared while the Host runs and reset when the service reloads. They leave Session history and model requests alone.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>
## Use this package

The Web bundle mounts `ctx.sessionStatus`. The `sessionStatus/follow` stream opens with a complete baseline for the Sessions the caller can access. Invoke `sessionStatus/mark` with the Session ID and the desired action. The Host checks Session access before looking up a cold Session and again before changing its record. A subscriber starts a new stream after a change in access.

<a id="understand-the-implementation"></a>
## Understand the implementation

The Host records turns completed while the service is active. Older history starts read. The `read` action clears a manual mark and acknowledges through the supplied turn. The `acknowledge` action advances the read position and preserves the manual mark. The `unread` action sets the manual mark and preserves the read position.

<a id="model-experience"></a>
## Model Experience

Reading records add no tools, prompts, or Session events.

#### KV Cache effect

None. The model request stays independent of reading state.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

The browser Session list still uses its own reminders. Connecting it to the Host stream, acknowledging rendered turns, and adding the read actions to the row menu remain open.

### Dev Note

See [Host protocol tests](tests/status.host.spec.ts).
