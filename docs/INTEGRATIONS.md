# VARA inside other programs

An editor, a terminal or another agent can start VARA and use it, through two open standards. There is one setup for all of them. VARA must be [installed](INSTALL.md) on the same computer and have a model (`vara setup`).

| The program speaks | It runs | What you get |
| --- | --- | --- |
| [Agent Client Protocol](https://agentclientprotocol.com) (ACP) | `vara acp` | VARA as an agent in that program: the conversation, each step with its file changes, the plan, the questions, the proof |
| only [Model Context Protocol](https://modelcontextprotocol.io) (MCP) | `vara mcp-serve` | VARA as tools the program's own agent can call: give a task, follow it, answer it, stop it, read its proof |

If a program speaks both, use ACP.

## The setup

Programs keep this in a settings file of their own, often JSON in your home folder or in the project, or behind an "add agent" or "add server" button. The name around it differs from one to the next; what stands inside is this.

For ACP:

```json
{ "vara": { "command": "vara", "args": ["acp"] } }
```

For MCP:

```json
{ "mcpServers": { "vara": { "command": "vara", "args": ["mcp-serve"] } } }
```

If the program cannot find `vara`, write its full path (`which vara`, on Windows `where vara`). Nobody types these commands: the program starts them and talks to them. If VARA has no model yet, a program with ACP offers to set it up; `vara acp --setup` does the same in a terminal.

## Who may say yes

VARA asks before the same steps as everywhere, by [your rules](REFERENCE.md). But a program may answer a question without showing it to you, and VARA cannot tell. So the answer depends on what is asked:

| VARA wants to | Where you answer |
| --- | --- |
| change a file, run a command (one that can lose work too), install a package | in the program, with the exact text of what would run, why, what it changes, where it connects, what leaves the computer and whether it can be undone |
| push or publish, send something out, open a private file, use a key or a sign-in, change VARA itself | only in VARA itself |

A question of the second kind appears in VARA's own interface, on this session: the browser page (`vara ui`, or the address of your `vara serve`) or the phone paired with it. The program shows that VARA is waiting, and where. Without an answer it is declined after the usual time. The terminal interface does not show these questions.

A program that has no way to ask you gets none of them: all of them then wait in VARA.

## What is guaranteed

- A program cannot turn on bypass or loosen what VARA asks. A session that was in bypass goes back to asking when a program opens it.
- Publishing asks every time a program drives VARA, even if your settings allow it elsewhere. Only a choice you had VARA remember answers for you.
- Every question and answer is in your activity record, with who gave it: `client:` and the program's name, or you.
- At the end of a task the program gets VARA's proof as VARA recorded it: what is proven, by which command, and what is not.
- The MCP servers a program brings along serve that session only. They are not saved, they get none of VARA's keys, and what they change or send asks like everything else.
- Over MCP a task only reads unless `build` is asked for, and its words count as coming from a program, not from you: a step that sends something out then asks you, unless your rules allow sending.
- Sessions are ordinary VARA sessions: you find them in the list, and can go on with them in VARA when the program is done.

## What is not

- The program's name is what it says about itself.
- Over ACP a program can list and open your VARA sessions of every folder, except your guests'. Over MCP it sees only the tasks started that way.
- A program you install runs as you. If it wants to do harm, it does not need VARA for it. These rules keep a yes from being given for you by accident or by an agent; they are not a sandbox.
- VARA reads files as they are saved, not what is still unsaved in an editor.
- Instructions in a folder (`AGENTS.md` and the like) are used only after you trusted that folder in VARA itself.
- When the program ends, VARA stops with it. The state is saved and the work can go on later.
- What a program shows is up to it. Some do not show plans, costs or modes.

## Other agents inside VARA

Early and little tested. VARA can give work to another coding agent that speaks the Agent Client Protocol: add one in Settings, Outside agents, from the public registry or with its command. It works on a copy of the project; VARA compares the files itself, asks before it brings changes back and runs its own checks, and what the other agent says counts as a report, not as proof. **A copy is not a prison:** the program runs with your account's rights on this machine. Whether a subscription may be used this way is for its company to say.
