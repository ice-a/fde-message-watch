import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const DEFAULT_STATE = {
  version: 1,
  settings: {
    defaultIntervalSec: 300,
    defaultTimeoutMs: 15000,
    maxResponseBytes: 3_000_000,
    concurrency: 5,
  },
  tasks: [],
  channels: [],
  browserTasks: [],
  browserSnapshots: [],
  events: [],
}

export class JsonStore {
  constructor(filePath) {
    this.filePath = filePath
    this.state = structuredClone(DEFAULT_STATE)
    this.writeChain = Promise.resolve()
  }

  async init() {
    await mkdir(path.dirname(this.filePath), { recursive: true })
    try {
      const raw = await readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw)
      this.state = {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        channels: Array.isArray(parsed.channels) ? parsed.channels : [],
        browserTasks: Array.isArray(parsed.browserTasks) ? parsed.browserTasks : [],
        browserSnapshots: Array.isArray(parsed.browserSnapshots) ? parsed.browserSnapshots : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      await this.persist()
    }
  }

  snapshot() {
    return structuredClone(this.state)
  }

  async persist() {
    const serialized = `${JSON.stringify(this.state, null, 2)}\n`
    const temporary = `${this.filePath}.${process.pid}.tmp`
    this.writeChain = this.writeChain.then(async () => {
      await writeFile(temporary, serialized, 'utf8')
      await rename(temporary, this.filePath)
    })
    return this.writeChain
  }

  async update(mutator) {
    const result = await mutator(this.state)
    await this.persist()
    return result
  }

  async addEvent(event) {
    const record = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...event,
    }
    this.state.events.unshift(record)
    this.state.events = this.state.events.slice(0, 300)
    await this.persist()
    return record
  }
}
