import type { Replay } from '@stacksjs/ts-game-engine/simulation/replay'
import { REPLAY_FORMAT } from '@stacksjs/ts-game-engine/simulation/replay'
import { MAX_SAVE_BYTES } from '@stacksjs/ts-game-engine/simulation/save'
import { downloadJSON } from './download-json'

export async function readReplayFile(file: Pick<File, 'size' | 'text'>, signal: AbortSignal): Promise<Replay> {
  signal.throwIfAborted()
  if (file.size > MAX_SAVE_BYTES) throw new Error('Choose a replay up to 64 MiB.')
  const text = await file.text()
  signal.throwIfAborted()
  let replay: Replay
  try { replay = JSON.parse(text) }
  catch { throw new Error('Could not read the replay file.') }
  if (replay?.format !== REPLAY_FORMAT) throw new Error('Choose a replay file. Open saved settlements under Saved games.')
  // The engine checks versions, the starting world and the entire command
  // timeline when opening the viewer, before the first frame is displayed.
  return replay
}

export function downloadReplay(replay: Replay): void {
  const text = JSON.stringify(replay)
  if (new TextEncoder().encode(text).length > MAX_SAVE_BYTES) throw new Error('This recording exceeds the 64 MiB file limit.')
  downloadJSON(`settlement-${replay.start.tick}-${replay.end}.replay.json`, text)
}
