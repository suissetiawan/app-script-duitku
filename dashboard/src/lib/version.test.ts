import { describe, expect, it } from 'vitest'
import { versionLabel } from './version'

describe('versionLabel', () => {
  it('shows only the tag for a production release label', () => {
    expect(versionLabel('v1.7.0 (99a2af8)')).toBe('v1.7.0')
    expect(versionLabel('v10.12.3')).toBe('v10.12.3')
  })
  it('keeps staging and unknown labels readable', () => {
    expect(versionLabel('staging main@99a2af8-dirty')).toBe('staging main@99a2af8-dirty')
    expect(versionLabel('')).toBe('dev')
    expect(versionLabel('dev')).toBe('dev')
  })
})
