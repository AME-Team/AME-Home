import {
  formatError,
  isRecord,
  parseJsonUnknown,
  readText,
  reportErrors,
  writeLine,
} from './lib.mts'

const REQUIRED_SCRIPTS = [
  'build',
  'check:extensions',
  'check:static',
  'check:suppressions',
  'dev',
  'format',
  'format:check',
  'lint',
  'lint:css',
  'lint:md',
  'lint:strict',
  'start',
  'typecheck',
  'validate:assets',
  'validate:json',
  'validate:manifest',
]

const VERSION_PATTERN = /^(?:\^|~)?\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?$/
const PACKAGE_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

function readStringMap(value: unknown, label: string, errors: string[]): Record<string, string> {
  if (!isRecord(value)) {
    errors.push(`${label}: expected an object`)
    return {}
  }
  const result: Record<string, string> = {}
  for (const [key, rawValue] of Object.entries(value)) {
    if (typeof rawValue !== 'string' || rawValue.length === 0) {
      errors.push(`${label}.${key}: expected a non-empty string`)
      continue
    }
    result[key] = rawValue
  }
  return result
}

function validateDependencies(
  label: string,
  dependencies: Record<string, string>,
  errors: string[],
): void {
  for (const [name, version] of Object.entries(dependencies)) {
    if (!VERSION_PATTERN.test(version)) {
      errors.push(`${label}.${name}: unsupported version specifier "${version}"`)
    }
  }
}

function compareDependencyMaps(
  label: string,
  packageDependencies: Record<string, string>,
  lockDependencies: Record<string, string>,
  errors: string[],
): void {
  for (const [name, version] of Object.entries(packageDependencies)) {
    if (!Object.hasOwn(lockDependencies, name)) {
      errors.push(`${label}.${name}: missing from package-lock.json root package`)
    } else if (lockDependencies[name] !== version) {
      errors.push(
        `${label}.${name}: package.json="${version}" but package-lock.json="${lockDependencies[name]}"`,
      )
    }
  }
  for (const name of Object.keys(lockDependencies)) {
    if (!Object.hasOwn(packageDependencies, name)) {
      errors.push(`${label}.${name}: present only in package-lock.json root package`)
    }
  }
}

function main(): void {
  const errors: string[] = []
  let pkg: Record<string, unknown> | undefined
  let lock: Record<string, unknown> | undefined

  try {
    const rawPackage = parseJsonUnknown(readText('package.json'), 'package.json')
    if (isRecord(rawPackage)) pkg = rawPackage
    else errors.push('package.json: root must be an object')

    const rawLock = parseJsonUnknown(readText('package-lock.json'), 'package-lock.json')
    if (isRecord(rawLock)) lock = rawLock
    else errors.push('package-lock.json: root must be an object')
  } catch (error) {
    errors.push(formatError(error))
  }

  if (pkg === undefined || lock === undefined) {
    reportErrors('Manifest validation', errors)
    return
  }

  const name = pkg.name
  if (typeof name !== 'string' || !PACKAGE_NAME_PATTERN.test(name)) {
    errors.push('package.json: name must be a lowercase package name')
  }
  const version = pkg.version
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
    errors.push('package.json: version must be semver')
  }
  if (pkg.private !== true) errors.push('package.json: private must be true')
  const engines = readStringMap(pkg.engines, 'package.json.engines', errors)
  if (!Object.hasOwn(engines, 'node') || engines.node.length === 0) {
    errors.push('package.json: engines.node is required')
  }

  const scripts = readStringMap(pkg.scripts, 'package.json.scripts', errors)
  for (const required of REQUIRED_SCRIPTS) {
    if (!Object.hasOwn(scripts, required)) {
      errors.push(`package.json.scripts.${required}: required script is missing`)
    }
  }
  for (const [scriptName, command] of Object.entries(scripts)) {
    if (/\s{2,}/.test(command) || command.trim() !== command) {
      errors.push(`package.json.scripts.${scriptName}: command must be normalized whitespace`)
    }
  }

  const dependencies = readStringMap(pkg.dependencies, 'package.json.dependencies', errors)
  const devDependencies = readStringMap(pkg.devDependencies, 'package.json.devDependencies', errors)
  validateDependencies('package.json.dependencies', dependencies, errors)
  validateDependencies('package.json.devDependencies', devDependencies, errors)

  if (lock.lockfileVersion !== 3) errors.push('package-lock.json: lockfileVersion must be 3')
  if (lock.name !== name) errors.push('package-lock.json: name does not match package.json')
  if (lock.version !== version) {
    errors.push('package-lock.json: version does not match package.json')
  }
  const packages = lock.packages
  if (!isRecord(packages)) {
    errors.push('package-lock.json: packages must be an object')
  } else {
    const rootPackage = packages['']
    if (!isRecord(rootPackage)) {
      errors.push('package-lock.json: packages[""] must be an object')
    } else {
      const rootDependencies = readStringMap(
        rootPackage.dependencies ?? {},
        'package-lock.json.packages[""].dependencies',
        errors,
      )
      const rootDevDependencies = readStringMap(
        rootPackage.devDependencies ?? {},
        'package-lock.json.packages[""].devDependencies',
        errors,
      )
      compareDependencyMaps('dependencies', dependencies, rootDependencies, errors)
      compareDependencyMaps('devDependencies', devDependencies, rootDevDependencies, errors)
      if (rootPackage.name !== name) {
        errors.push('package-lock.json: root package name does not match package.json')
      }
      if (rootPackage.version !== version) {
        errors.push('package-lock.json: root package version does not match package.json')
      }
    }
  }

  if (pkg.overrides !== undefined) {
    const rawOverrides = pkg.overrides
    if (!isRecord(rawOverrides)) {
      errors.push('package.json.overrides: expected an object')
    } else {
      for (const [overrideName, rawOverride] of Object.entries(rawOverrides)) {
        if (typeof rawOverride !== 'string' || !VERSION_PATTERN.test(rawOverride)) {
          errors.push(`package.json.overrides.${overrideName}: expected a version specifier`)
        }
      }
    }
  }

  reportErrors('Manifest validation', errors)
  if (errors.length === 0) {
    writeLine('Manifest validation OK: package.json and package-lock.json are consistent')
  }
}

main()
