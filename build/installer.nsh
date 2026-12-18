; Campus Quest's Windows installer, on top of electron-builder's NSIS template (package.json, build.nsis.include).
;  - A Welcome page (the template has none by default).
;  - The Finish page: "Play Campus Quest now" and "Create a desktop shortcut", both ticked. A silent install (/S)
;    makes the desktop shortcut too.
;  - The uninstaller removes that shortcut. Saved games and settings (%APPDATA%\Campus Quest) are kept, so a
;    reinstall or an update carries on where the player left off.

; GAME_ABOUT (what this release holds: one story or all three) and GAME_SIZE come from about.nsh, written by
; scripts/build-desktop.mjs for each build.
!include "${BUILD_RESOURCES_DIR}\about.nsh"

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Campus Quest"
  !define MUI_WELCOMEPAGE_TEXT "This will install Campus Quest ${VERSION} on your computer.$\r$\n$\r$\n${GAME_ABOUT}$\r$\n$\r$\nIt needs about ${GAME_SIZE} of disk space and plays without an internet connection.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function MakeDesktopShortcut
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
    System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE "Campus Quest is installed"
  !define MUI_FINISHPAGE_TEXT "Campus Quest is ready to play. You can start it any time from the Start menu.$\r$\n$\r$\nYour progress saves as you play."
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Play Campus Quest now"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Create a desktop shortcut"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "MakeDesktopShortcut"
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customInstall
  ; No Finish page in a silent install: make the desktop shortcut here.
  ${if} ${Silent}
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${endif}
!macroend

!macro customUnInstall
  ; An update runs the old uninstaller first: keep the shortcut then.
  ${ifNot} ${isUpdated}
    WinShell::UninstShortcut "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  ${endIf}
!macroend
