!macro customInstall
  ; Store optional pre-configured on-prem server defaults cleanly in HKCU for first run.
  ${If} $0 != ""
    WriteRegStr HKCU "Software\LedgerWorks\Desktop" "InstallDir" "$INSTDIR"
  ${EndIf}
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\LedgerWorks\Desktop"
!macroend
