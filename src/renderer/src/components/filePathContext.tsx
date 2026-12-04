import { createContext, useContext } from 'react'

/** Where on this Mac a file the person dropped in lives. A File cannot say: only the app's bridge can (see usePuppy's `pathOf`). */
export const FilePathContext = createContext<(file: File) => string>(() => '')
export const usePathOf = () => useContext(FilePathContext)
