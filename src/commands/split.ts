import inquirer from 'inquirer'
import simpleGit from 'simple-git'
import { getStagedDiff } from '../git'
import { generateSplitCommits } from '../ai'

const git = simpleGit()

export async function splitCommand() {

  const isRepo = await git.checkIsRepo()
  if (!isRepo) {
    console.error('Not a git repository. Run git init first.')
    process.exit(1)
  }

  let diff : string

  try {
    diff=await getStagedDiff();
  } catch (error) {
    console.error('Failed to get staged diff',error)
    process.exit(1)
  }

  if(!diff){
    console.log('No staged changes');
    process.exit(0);
  }

  let commits: {message:string,files:string[]}[]
  try {
    process.stdout.write('Analyzing diff and splitting into commits...')
    commits = await generateSplitCommits(diff)
    process.stdout.write(' done!\n')
  } catch (error) {
    console.error('Failed to generate commits',error)
    process.exit(1)
  }

  if (commits.length === 0) {
    console.log('AI returned no commits. Try again.')
    process.exit(1)
  }
  // Validate the complete AI split plan before modifying the Git index.
  const stagedFiles = await git.diff(['--staged', '--name-only'])
  const stagedFileList = stagedFiles
    .trim()
    .split('\n')
    .filter(Boolean)
  const stagedFileSet = new Set(stagedFileList)
  const assignedFiles = new Set<string>()
  const duplicateFiles = new Set<string>()

  for (const commit of commits) {
    if (!commit.message || !commit.message.trim() || !Array.isArray(commit.files) || commit.files.length === 0) {
      console.error('AI returned an invalid commit entry in split plan.')
      process.exit(1)
    }

    const invalidFiles = commit.files.filter(f => !stagedFileSet.has(f))
    if (invalidFiles.length > 0) {
      console.error(`AI returned files that are not staged: ${invalidFiles.join(', ')}`)
      console.error('Try running commit-craft split again.')
      process.exit(1)
    }

    for (const file of commit.files) {
      if (assignedFiles.has(file)) {
        duplicateFiles.add(file)
      }
      assignedFiles.add(file)
    }
  }

  if (duplicateFiles.size > 0) {
    console.error(`AI assigned duplicate files across commits: ${Array.from(duplicateFiles).join(', ')}`)
    console.error('Try running commit-craft split again.')
    process.exit(1)
  }

  const missingFiles = stagedFileList.filter(f => !assignedFiles.has(f))
  if (missingFiles.length > 0) {
    console.error(`AI omitted staged files from split plan: ${missingFiles.join(', ')}`)
    console.error('Try running commit-craft split again.')
    process.exit(1)
  }


  console.log(`\nFound ${commits.length} logical commits:\n`)
  commits.forEach((c, i) => {
    console.log(`  ${i + 1}. ${c.message}`)
    c.files.forEach(f => console.log(`     - ${f}`))
  })

  const { confirm } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirm',
      message: '\nProceed with these commits?',
      default: true,
    },
  ])

  if (!confirm) {
    console.log('Aborted.')
    return
  }

  // Snapshot the staged index tree so unstaged working-tree edits are never committed.
  let savedTree: string
  try {
    savedTree = (await git.raw(['write-tree'])).trim()
    await git.reset(['HEAD'])
  } catch (err) {
    console.error(' Failed to prepare staged index for splitting:', err)
    process.exit(1)
  }

  // Commit each group using the exact staged blobs from savedTree.
  for (const commit of commits) {
    try {
      await git.raw(['reset', savedTree, '--', ...commit.files])
      await git.commit(commit.message)
      console.log(`${commit.message}`)
    } catch (err) {
      console.error(`\n Failed on commit: "${commit.message}"`)
      console.error('Your changes may be partially committed. Run git status to check.')
      process.exit(1)
    }
  }

  console.log('\nAll commits done!')
}