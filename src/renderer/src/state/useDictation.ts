import { useEffect, useReducer, useRef, useState, type RefObject } from 'react'
import { dictationBase, dictationNote, dictationReducer, NOT_DICTATING, withDictation, type DictationBase } from './dictation'
import { readableError } from './usePuppy'

/**
 * The mic button for one message box. Click once to start, again to stop. What is said goes into the draft where the caret was, a
 * little at a time as it is heard, and the box is for reading while that goes on (see `dictating`).
 */
export function useDictation(box: RefObject<HTMLTextAreaElement | null>, draft: string, onChange: (draft: string) => void) {
  const [available, setAvailable] = useState(false)
  const [ui, dispatch] = useReducer(dictationReducer, NOT_DICTATING)
  /** The draft either side of the caret when it started: every update is made from this, so each replaces the last. */
  const base = useRef<DictationBase>({ before: '', after: '' })
  const caret = useRef(0)
  // The listeners below outlive any one render, so they read these rather than the render they were made in.
  const latest = useRef({ phase: ui.phase, onChange })
  latest.current = { phase: ui.phase, onChange }

  useEffect(() => {
    let mounted = true
    window.puppy.isDictationAvailable().then(
      (yes) => mounted && setAvailable(yes),
      () => undefined,
    )
    return () => {
      mounted = false
    }
  }, [])

  useEffect(
    () =>
      window.puppy.onDictation((event) => {
        if (latest.current.phase === 'idle') return // not ours: another message box's go, or one that is over
        if (event.type === 'text') {
          const next = withDictation(base.current, event.text)
          caret.current = next.caret
          latest.current.onChange(next.value)
        }
        dispatch(event)
        if (event.type === 'ended') {
          // Back to typing, with the caret after the words that went in.
          requestAnimationFrame(() => {
            box.current?.focus()
            box.current?.setSelectionRange(caret.current, caret.current)
          })
        }
      }),
    [box],
  )

  // Going away (another view, say) with the microphone on turns it off.
  useEffect(
    () => () => {
      if (latest.current.phase !== 'idle') void window.puppy.stopDictation()
    },
    [],
  )

  const toggle = () => {
    if (ui.phase === 'idle') {
      const element = box.current
      const start = element?.selectionStart ?? draft.length
      base.current = dictationBase(draft, start, element?.selectionEnd ?? start)
      caret.current = start
      dispatch({ type: 'begin' })
      window.puppy.startDictation().catch((failure) => dispatch({ type: 'failed', error: readableError(failure) }))
    } else if (ui.phase !== 'stopping') {
      dispatch({ type: 'stop' })
      void window.puppy.stopDictation()
    }
  }

  return { available, ui, note: dictationNote(ui), dictating: ui.phase !== 'idle', toggle }
}
