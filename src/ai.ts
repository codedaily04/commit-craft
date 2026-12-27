
import Groq from 'groq-sdk'
import 'dotenv/config'
import { getConfig } from './config'
import { resolvePreferences } from './preferences/resolver'
import { UserPreferences } from './preferences/types'

function getGroqClient() {
  const apiKey = getConfig('GROQ_API_KEY') || process.env.GROQ_API_KEY

  if (!apiKey) {
    throw new Error(
      'No API key found. Run: commit-craft config --key your_api_key'
    )
  }

  return new Groq({ apiKey })
}

function getPreferenceInstructions(preferences: UserPreferences): string {
  const scopeInstruction = preferences.defaultScope
    ? `- Use "${preferences.defaultScope}" as the default scope in the Conventional Commit format: <type>(scope): <description>`
    : '- Add a scope only when it is clearly relevant.'

  return `
Additional user preferences:
- Write in ${preferences.language}.
${scopeInstruction}
- Keep the first line within ${preferences.maxSubjectLength} characters.
`
}

function limitSubjectLength(message: string, maxLength: number): string {
  const lines = message.trim().split('\n')

  const firstLine = lines[0] ?? ''

  if (firstLine.length <= maxLength) {
    return lines.join('\n')
  }

  lines[0] = firstLine.slice(0, maxLength).trimEnd()

  return lines.join('\n')
}

export async function listGroqModels(): Promise<{ id: string }[]> {
  const groq = getGroqClient()
  const response = await groq.models.list()
  return response.data
}

export async function generateCommitMessage(
  diff: string,
  regenerate: boolean = false
): Promise<string> {
  const groq = getGroqClient()
  const preferences = resolvePreferences()

  const prompt = `
You are an expert developer. Based on the git diff below, write a commit message following the Conventional Commits format.

Rules:
- Format: <type>(optional-scope): <short description>
- If a default scope is configured, use it in the commit message.
- If no scope is configured, omit the scope.
- Types: feat, fix, chore, docs, refactor, test, style
- Be specific and clear.
- Only return the commit message, nothing else.
${getPreferenceInstructions(preferences)}
${regenerate ? '- This is a regeneration attempt. Provide a different alternative message.' : ''}

Git diff:
${diff}
`

  const response = await groq.chat.completions.create({
    model: preferences.model,
    messages: [{ role: 'user', content: prompt }],
  })

  const content = response.choices[0]?.message?.content

  if (!content) {
    throw new Error('No content returned from Groq API')
  }

  return limitSubjectLength(content, preferences.maxSubjectLength)
}

export async function generateSplitCommits(
  diff: string
): Promise<{ message: string; files: string[] }[]> {
  const groq = getGroqClient()
  const preferences = resolvePreferences()

  const prompt = `
You are an expert developer. Analyze the git diff below and split it into logical commits.

Rules:
- Group related changes together into one commit.
- Each commit must follow Conventional Commits format: <type>(optional-scope): <short description>
- If a default scope is configured, use it in each commit message.
- If no scope is configured, omit the scope.
- Types: feat, fix, chore, docs, refactor, test, style
- Return ONLY a JSON array. No explanation, markdown, or backticks.
- Each item must have "message" (string) and "files" (array of file paths).
${getPreferenceInstructions(preferences)}

Example output:
[
  { "message": "feat: add login endpoint", "files": ["src/auth.ts", "src/routes.ts"] },
  { "message": "chore: update dependencies", "files": ["package.json"] }
]

Git diff:
${diff}
`

  const response = await groq.chat.completions.create({
    model: preferences.model,
    messages: [{ role: 'user', content: prompt }],
  })

  const content = response.choices[0]?.message?.content

  if (!content) {
    throw new Error('No content returned from Groq API')
  }

  try {
    const cleaned = content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
    const commits = JSON.parse(cleaned)

    if (!Array.isArray(commits)) {
      throw new Error('Expected an array of commits.')
    }

    return commits.map((commit) => {
      if (
        typeof commit !== 'object' ||
        commit === null ||
        typeof commit.message !== 'string' ||
        !Array.isArray(commit.files)
      ) {
        throw new Error('Invalid commit entry.')
      }

      return {
        message: limitSubjectLength(commit.message, preferences.maxSubjectLength),
        files: commit.files,
      }
    })
  } catch {
    throw new Error('AI returned invalid JSON or commit data. Try again.')
  }
}

export async function generatePRDescription(
  commitLog: string
): Promise<string> {
  const groq = getGroqClient()
  const preferences = resolvePreferences()

  const prompt = `
You are an expert developer. Based on the commit log below, write a Pull Request title and description in markdown.

Rules:
- First line is the PR title.
- Keep the title within the configured subject-length limit.
- Then a blank line.
- Include these sections:
  ## What changed
  ## Why
  ## How to test
- Be concise and professional.
- Only return the markdown, nothing else.
${getPreferenceInstructions(preferences)}

Commit log:
${commitLog}
`

  const response = await groq.chat.completions.create({
    model: preferences.model,
    messages: [{ role: 'user', content: prompt }],
  })

  const content = response.choices[0]?.message?.content

  if (!content) {
    throw new Error('No content returned from Groq API')
  }

  return limitSubjectLength(content, preferences.maxSubjectLength)
}
