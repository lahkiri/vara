# Models: a key, an account, or your OpenCode

**English** · [العربية](ar/PROVIDERS.md)

VARA brings no model of its own. Settings → Models adds as many providers as you like. All their models are in every chat's list, and the default one only comes first.

| You have | What to choose | What it costs |
| --- | --- | --- |
| A key from a provider | That provider, and paste the key | What the provider asks |
| ChatGPT Plus or Pro | **ChatGPT plan**, then Continue with ChatGPT | Included in your plan, within its limits |
| An OpenRouter account | **OpenRouter**, then Sign in instead | What OpenRouter asks |
| OpenCode, or an account it can sign in to (GitHub Copilot, GitLab, Poe and more) | **OpenCode** | As in OpenCode |
| A provider nobody here knows, with an address like OpenAI's | **Your own**, with a key, without one, or with OAuth | What it asks |
| A model on your own computer | Ollama or LM Studio | Nothing |

## ChatGPT plan

It works the way [OpenAI describes for open-source programs](https://developers.openai.com/siwc/token-sharing-open-source): VARA registers under its own name while you sign in, and you decide there whether it may use your plan. It cannot see your ChatGPT conversations. How much it may use is set in [ChatGPT's settings](https://chatgpt.com/settings/usage). If the browser is on another device, paste the address it ended on.

## OpenCode

VARA uses every model your [OpenCode](https://opencode.ai) can reach. It takes the OpenCode you have, or fetches one from the npm registry into VARA's own folder, compared with its checksum. **Connect a provider** adds one to OpenCode with a key, or with a sign-in where OpenCode has one.

- OpenCode asks the model. **VARA does the work**: its tools, its permissions, its proof, its limits. OpenCode gets no tool of its own and does not see your project.
- What you connect is kept by OpenCode, in its own file, as if you had done it there. It is not in VARA's vault.
- Your OpenCode's plugins and MCP servers are not started, and VARA's chats are not in its history.
- OpenCode's free models have a limit, and some of their makers use what is sent to improve them. Do not send private code there.

## Any other provider with OAuth

Under **Your own**, switch on "It signs in with OAuth". You need its two addresses and a client ID: register VARA as an app with the provider first, with `http://127.0.0.1:17455/callback` as the way back. VARA renews the sign-in by itself.

## Not offered

Signing in with a Claude subscription. Anthropic [does not permit it](https://code.claude.com/docs/en/legal-and-compliance) to other programs. Claude's models work with an API key.

## Where it is kept

Keys and sign-ins lie encrypted in VARA's vault on this computer, and no page or agent can read them back. Signing out also tells the provider, where it takes that.
