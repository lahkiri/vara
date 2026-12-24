import { GithubAccount } from './account.js'
import { GithubBroker } from './broker.js'

/** One of each per VARA process: the card, the settings and every session share them. */
export const github = new GithubAccount()
export const githubDoor = new GithubBroker(github)
