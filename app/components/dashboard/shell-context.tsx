"use client";

import { createContext, useContext, useEffect } from "react";

const ShellContext = createContext<{ setFocused: (on: boolean) => void }>({ setFocused: () => undefined });

export const ShellProvider = ShellContext.Provider;

/**
 * While `on`, a phone shows the page by itself: no top bar and no bottom bar,
 * the way the app shows a group once you are inside it. The page draws its own
 * heading and way back. A desktop is unaffected: its sidebar always stays.
 */
export function useFocusedScreen(on: boolean) {
    const { setFocused } = useContext(ShellContext);
    useEffect(() => {
        setFocused(on);
        return () => setFocused(false);
    }, [on, setFocused]);
}
