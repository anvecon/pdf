; Anvecon PDF: custom NSIS hooks for electron-builder (nsis.include in electron-builder.yml).
;
; Page order: license (Apache-2.0, "I accept" checkbox) -> for all users / only me -> directory
; (with the upgrade notice) -> shortcut / PDF options -> install -> finish. There is no welcome page.
;
; License page: the licensePage macro below (assistedInstaller.nsh inserts it first) shows the
; repo's LICENSE in English for every installer language, with a translated header subtitle.
; It is defined here rather than with electron-builder's nsis.license option because the pages
; after it need their own defines (install mode leave callback, directory page texts), and only
; this macro can set them after MUI_PAGE_LICENSE has consumed its own. Do not set nsis.license
; or add build/license*.txt / eula*.txt: electron-builder would define licensePage too, and the
; duplicate macro fails the build. Skipped: silent installs (NSIS skips all pages), auto-update
; (--updated) and the elevated inner instance of a per-machine install (the user has already
; accepted in the outer instance, before choosing "for all users").
;
; Adds an "options" page after the directory page with three checkboxes:
;   - desktop shortcut      (default on)
;   - Start menu shortcut   (default on)
;   - open PDF files with Anvecon PDF (default off)
;
; createDesktopShortcut / createStartMenuShortcut are false in electron-builder.yml, so
; electron-builder defines DO_NOT_CREATE_*_SHORTCUT and leaves both shortcuts to this file:
; customInstall creates the checked ones, customUnInstall removes them.
;
; Windows 10/11 do not let an app make itself the default handler. The .pdf ProgID, its icon
; and "Open with" entry are always registered by electron-builder (fileAssociations). This file
; also always registers the app under RegisteredApplications so it is listed in Default apps.
; The third checkbox only opens Windows' Default apps settings after setup; the user picks
; the app there.
;
; Choices are remembered in <SHELL_CONTEXT>\Software\Anvecon PDF\InstallerOptions (HKCU for a
; per-user install) and pre-checked on the next install/upgrade, so a shortcut the user turned
; off is not recreated. The PDF option is not remembered: re-opening Settings on every upgrade
; would be noise.
;
; Upgrade notice: when a version is installed, the directory page says so (upgrade, reinstall or
; downgrade, with both versions) in its top text and header subtitle; see anvDetectInstalled.
;
; Silent install (/S): no page, no Settings window; shortcuts from the remembered choices or
; the defaults (desktop + Start menu) on a fresh install.
;
; Warnings are errors (makensis -WX): anything only the installer uses stays out of the
; uninstaller build (BUILD_UNINSTALLER) and vice versa.
;
; Rename "ANVECON PDF" -> "Anvecon PDF" (0.5.1): registry key and value names and NTFS file
; names are case-insensitive, so Software\ANVECON PDF written by 0.5.0 and earlier IS
; Software\Anvecon PDF (no fallback read needed), and the old "ANVECON PDF.lnk" shortcuts are
; found by the same checks. Only the stored spelling would stay old: customInstall deletes the
; shortcuts and the RegisteredApplications value before writing them, so the new spelling shows.

!include LogicLib.nsh
!include WinVer.nsh
!include nsDialogs.nsh
!include WordFunc.nsh

!define ANV_APP_KEY "Software\Anvecon PDF"
!define ANV_OPTIONS_KEY "${ANV_APP_KEY}\InstallerOptions"
!define ANV_CAPS_KEY "${ANV_APP_KEY}\Capabilities"
; Value name under Software\RegisteredApplications; also the registeredAppUser/Machine URI value.
!define ANV_REGISTERED_NAME "Anvecon PDF"
!define ANV_REGISTERED_NAME_URI "Anvecon%20PDF"
; Must match fileAssociations[0].name in electron-builder.yml (electron-builder uses it as ProgID).
!define ANV_PDF_PROGID "PDF Document"

!ifndef BUILD_UNINSTALLER

Var anvDesktop       ; 1/0
Var anvStartMenu     ; 1/0
Var anvOpenPdf       ; 1/0
Var anvLoadedMode    ; $installMode the choices were loaded for
Var anvDialog
Var anvCbDesktop
Var anvCbStartMenu
Var anvCbOpenPdf
Var anvOldVersion        ; DisplayVersion of the installation this setup replaces, "" if none
Var anvUpgradeText       ; directory page top text
Var anvUpgradeSubtitle   ; directory page header subtitle

; License page, inserted by assistedInstaller.nsh right after skipPageIfUpdated (which has just
; defined MUI_PAGE_CUSTOMFUNCTION_PRE) and before the install mode page.
!macro licensePage
  !ifdef MUI_PAGE_CUSTOMFUNCTION_PRE
    !define ANV_LICENSE_SKIP_UPDATED "${MUI_PAGE_CUSTOMFUNCTION_PRE}"
    !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  !endif
  Function anvLicensePre
    ${If} ${isUpdated}
    ${OrIf} ${UAC_IsInnerInstance}
      Abort
    ${EndIf}
    !ifdef ANV_LICENSE_SKIP_UPDATED
      ; electron-builder's skipPageIfUpdated: a no-op here (the --updated case aborted above),
      ; called so the function stays referenced (an unreferenced function is a warning).
      Call ${ANV_LICENSE_SKIP_UPDATED}
    !endif
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE anvLicensePre
  !define MUI_PAGE_HEADER_SUBTEXT "$(anvLicenseSubtitle)"
  !define MUI_LICENSEPAGE_CHECKBOX
  ; One English file for all languages: no LicenseLangString per language needed.
  !insertmacro MUI_PAGE_LICENSE "${PROJECT_DIR}\LICENSE"

  ; Defines for the next pages (MUI_PAGE_LICENSE has consumed and undefined its own).

  ; The install mode page (per user / per machine, multiUserUi.nsh) calls
  ; MUI_PAGE_CUSTOMFUNCTION_LEAVE after it has applied the user's choice: detect again for that
  ; mode before the directory page. (An elevated inner instance skips that page and always
  ; installs per machine; anvDetectInstalled treats it so when customInit calls it.)
  !ifndef INSTALL_MODE_PER_ALL_USERS
    !define MUI_PAGE_CUSTOMFUNCTION_LEAVE anvDetectInstalled
  !endif

  ; Upgrade notice on the directory page: MUI_PAGE_DIRECTORY takes its top text and header
  ; subtitle from these defines (the install mode page in between uses neither). The variables
  ; are filled by anvDetectInstalled: the stock texts when nothing is installed, the upgrade /
  ; reinstall / downgrade notice otherwise.
  !ifdef allowToChangeInstallationDirectory
    !define MUI_DIRECTORYPAGE_TEXT_TOP "$anvUpgradeText"
    !define MUI_PAGE_HEADER_SUBTEXT "$anvUpgradeSubtitle"
  !endif
!macroend

; ---------------------------------------------------------------------------------------------
; Labels. tr, en and ru are translated; every other language electron-builder bundles gets the
; English text (an unset LangString would be a warning, and warnings are errors).
; LCIDs: electron-builder's bundledLanguages (app-builder-lib/out/util/langs.js). If
; nsis.installerLanguages is ever restricted, keep this list in step with it.

!macro anvEnglishStrings LANGID
  LangString anvLicenseSubtitle ${LANGID} "${PRODUCT_NAME} is free software under the Apache License 2.0. It is provided as is, without warranty."
  LangString anvTopUpgrade ${LANGID} "${PRODUCT_NAME} $anvOldVersion is installed. Setup will upgrade it to ${VERSION}. Your settings, signatures, stamps and scan profiles are kept."
  LangString anvTopSame ${LANGID} "${PRODUCT_NAME} ${VERSION} is already installed. Setup will reinstall it (repair). Your settings, signatures, stamps and scan profiles are kept."
  LangString anvTopDowngrade ${LANGID} "A newer version, ${PRODUCT_NAME} $anvOldVersion, is installed. Setup will replace it with the older version ${VERSION}. Your settings, signatures, stamps and scan profiles are kept, but some settings may not work in the older version."
  LangString anvSubUpgrade ${LANGID} "Upgrade $anvOldVersion → ${VERSION}"
  LangString anvSubSame ${LANGID} "Reinstall ${VERSION}"
  LangString anvSubDowngrade ${LANGID} "Downgrade $anvOldVersion → ${VERSION} (older version)"
  LangString anvOptTitle ${LANGID} "Shortcuts and PDF files"
  LangString anvOptSubtitle ${LANGID} "Choose which shortcuts to create and how PDF files open."
  LangString anvOptDesktop ${LANGID} "Create a desktop shortcut"
  LangString anvOptStartMenu ${LANGID} "Create a Start menu shortcut"
  LangString anvOptOpenPdf ${LANGID} "Open PDF files with Anvecon PDF"
  LangString anvOptOpenPdfNote ${LANGID} "Windows lets only you choose the default app. After setup, Windows' Default apps settings open: choose Anvecon PDF for .pdf there."
!macroend

; en_US de_DE fr_FR es_ES zh_CN zh_TW ja_JP ko_KR it_IT nl_NL da_DK sv_SE nb_NO fi_FI
; pt_PT pt_BR pl_PL uk_UA cs_CZ sk_SK hu_HU ar_SA th_TH vi_VN
!insertmacro anvEnglishStrings 1033
!insertmacro anvEnglishStrings 1031
!insertmacro anvEnglishStrings 1036
!insertmacro anvEnglishStrings 3082
!insertmacro anvEnglishStrings 2052
!insertmacro anvEnglishStrings 1028
!insertmacro anvEnglishStrings 1041
!insertmacro anvEnglishStrings 1042
!insertmacro anvEnglishStrings 1040
!insertmacro anvEnglishStrings 1043
!insertmacro anvEnglishStrings 1030
!insertmacro anvEnglishStrings 1053
!insertmacro anvEnglishStrings 1044
!insertmacro anvEnglishStrings 1035
!insertmacro anvEnglishStrings 2070
!insertmacro anvEnglishStrings 1046
!insertmacro anvEnglishStrings 1045
!insertmacro anvEnglishStrings 1058
!insertmacro anvEnglishStrings 1029
!insertmacro anvEnglishStrings 1051
!insertmacro anvEnglishStrings 1038
!insertmacro anvEnglishStrings 1025
!insertmacro anvEnglishStrings 1054
!insertmacro anvEnglishStrings 1066

; tr_TR
LangString anvLicenseSubtitle 1055 "${PRODUCT_NAME}, Apache License 2.0 kapsamında özgür bir yazılımdır. Olduğu gibi, hiçbir garanti olmaksızın sunulur."
LangString anvTopUpgrade 1055 "${PRODUCT_NAME} $anvOldVersion yüklü. Kurulum bunu ${VERSION} sürümüne yükseltecek. Ayarlarınız, imzalarınız, kaşeleriniz ve tarama profilleriniz korunur."
LangString anvTopSame 1055 "${PRODUCT_NAME} ${VERSION} zaten yüklü. Kurulum aynı sürümü yeniden yükleyecek (onarım). Ayarlarınız, imzalarınız, kaşeleriniz ve tarama profilleriniz korunur."
LangString anvTopDowngrade 1055 "Daha yeni bir sürüm yüklü: ${PRODUCT_NAME} $anvOldVersion. Kurulum bunu eski ${VERSION} sürümüyle değiştirecek. Ayarlarınız, imzalarınız, kaşeleriniz ve tarama profilleriniz korunur; ancak bazı ayarlar eski sürümde çalışmayabilir."
LangString anvSubUpgrade 1055 "Yükseltme: $anvOldVersion → ${VERSION}"
LangString anvSubSame 1055 "Yeniden yükleme: ${VERSION}"
LangString anvSubDowngrade 1055 "Sürüm düşürme: $anvOldVersion → ${VERSION} (eski sürüm)"
LangString anvOptTitle 1055 "Kısayollar ve PDF dosyaları"
LangString anvOptSubtitle 1055 "Oluşturulacak kısayolları ve PDF dosyalarının nasıl açılacağını seçin."
LangString anvOptDesktop 1055 "Masaüstü kısayolu oluştur"
LangString anvOptStartMenu 1055 "Başlat menüsü kısayolu oluştur"
LangString anvOptOpenPdf 1055 "PDF dosyalarını Anvecon PDF ile aç"
LangString anvOptOpenPdfNote 1055 "Varsayılan uygulamayı Windows'ta yalnızca siz seçebilirsiniz. Kurulumdan sonra Windows'un Varsayılan uygulamalar ayarları açılır: orada .pdf için Anvecon PDF'i seçin."

; ru_RU
LangString anvLicenseSubtitle 1049 "${PRODUCT_NAME} — свободное программное обеспечение по лицензии Apache License 2.0. Предоставляется «как есть», без каких-либо гарантий."
LangString anvTopUpgrade 1049 "Установлена версия ${PRODUCT_NAME} $anvOldVersion. Программа установки обновит её до ${VERSION}. Ваши настройки, подписи, печати и профили сканирования сохранятся."
LangString anvTopSame 1049 "Версия ${PRODUCT_NAME} ${VERSION} уже установлена. Программа установки переустановит её (восстановление). Ваши настройки, подписи, печати и профили сканирования сохранятся."
LangString anvTopDowngrade 1049 "Установлена более новая версия ${PRODUCT_NAME} $anvOldVersion. Она будет заменена более старой версией ${VERSION}. Настройки, подписи, печати и профили сканирования сохранятся, но часть настроек может не работать."
LangString anvSubUpgrade 1049 "Обновление: $anvOldVersion → ${VERSION}"
LangString anvSubSame 1049 "Переустановка: ${VERSION}"
LangString anvSubDowngrade 1049 "Понижение версии: $anvOldVersion → ${VERSION} (старая версия)"
LangString anvOptTitle 1049 "Ярлыки и PDF-файлы"
LangString anvOptSubtitle 1049 "Выберите, какие ярлыки создать и чем открывать PDF-файлы."
LangString anvOptDesktop 1049 "Создать ярлык на рабочем столе"
LangString anvOptStartMenu 1049 "Создать ярлык в меню «Пуск»"
LangString anvOptOpenPdf 1049 "Открывать PDF-файлы в Anvecon PDF"
LangString anvOptOpenPdfNote 1049 "Приложение по умолчанию в Windows выбирает только пользователь. После установки откроются параметры Windows «Приложения по умолчанию»: выберите там Anvecon PDF для .pdf."

; Used by anvDetectInstalled (customHeader). Reads DisplayVersion from the uninstall key
; electron-builder writes (UNINSTALL_APP_KEY, or the older APP_GUID form) under ROOT into
; $anvOldVersion, if it is still empty.
!macro anvReadInstalledVersion ROOT
  ${If} $anvOldVersion == ""
    ReadRegStr $anvOldVersion ${ROOT} "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
  ${EndIf}
  !ifdef UNINSTALL_REGISTRY_KEY_2
    ${If} $anvOldVersion == ""
      ReadRegStr $anvOldVersion ${ROOT} "${UNINSTALL_REGISTRY_KEY_2}" DisplayVersion
    ${EndIf}
  !endif
!macroend

!endif ; !BUILD_UNINSTALLER

; ---------------------------------------------------------------------------------------------
; customHeader: top level, after electron-builder's own includes (its Vars such as
; $oldDesktopLink and $installMode exist here). Installer-only functions live here.

!macro customHeader
  !ifndef BUILD_UNINSTALLER

    ; Finds the installation this setup will replace and sets the directory page texts.
    ; Same rule as installSection.nsh: a per-machine install removes the per-machine version and
    ; a per-user one; a per-user install removes only the per-user version. Only reads the
    ; registry, so it is also safe for silent installs (where no page shows the texts).
    Function anvDetectInstalled
      Push $0
      Push $1
      StrCpy $anvOldVersion ""
      ${If} $installMode == "all"
      ${OrIf} ${UAC_IsInnerInstance}
        ; per machine (the elevated inner instance always is, see the install mode page)
        !insertmacro anvReadInstalledVersion HKLM
      ${EndIf}
      !insertmacro anvReadInstalledVersion HKCU
      ClearErrors

      ${If} $anvOldVersion == ""
        ; Nothing to replace: the stock texts. $(^DirText) ends with $_CLICK, which NSIS only
        ; fills when a page is shown; add "Click Next to continue." if it came out empty here.
        StrCpy $anvUpgradeText "$(^DirText)"
        StrLen $0 "$(^ClickNext)"
        StrCpy $1 $anvUpgradeText "" -$0
        ${If} $1 != "$(^ClickNext)"
          StrCpy $anvUpgradeText "$anvUpgradeText$(^ClickNext)"
        ${EndIf}
        StrCpy $anvUpgradeSubtitle "$(MUI_TEXT_DIRECTORY_SUBTITLE)"
      ${Else}
        ; 0: same version, 1: the installed one is newer, 2: this setup is newer
        ${VersionCompare} "$anvOldVersion" "${VERSION}" $0
        ${If} $0 == 0
          StrCpy $anvUpgradeText "$(anvTopSame)"
          StrCpy $anvUpgradeSubtitle "$(anvSubSame)"
        ${ElseIf} $0 == 1
          StrCpy $anvUpgradeText "$(anvTopDowngrade)"
          StrCpy $anvUpgradeSubtitle "$(anvSubDowngrade)"
        ${Else}
          StrCpy $anvUpgradeText "$(anvTopUpgrade)"
          StrCpy $anvUpgradeSubtitle "$(anvSubUpgrade)"
        ${EndIf}
      ${EndIf}
      Pop $1
      Pop $0
    FunctionEnd

    ; Loads the remembered choices for the current install mode (per-user: HKCU, per-machine:
    ; HKLM). Called from customInit (covers silent installs) and again when the page is shown,
    ; in case the user switched the install mode on the previous page.
    Function anvLoadOptions
      ${If} $anvLoadedMode == $installMode
        Return
      ${EndIf}
      StrCpy $anvLoadedMode $installMode

      StrCpy $anvDesktop 1
      StrCpy $anvStartMenu 1
      StrCpy $anvOpenPdf 0

      ClearErrors
      ReadRegDWORD $0 SHELL_CONTEXT "${ANV_OPTIONS_KEY}" "DesktopShortcut"
      ${IfNot} ${Errors}
        ${If} $0 = 0
          StrCpy $anvDesktop 0
        ${EndIf}
        ClearErrors
        ReadRegDWORD $0 SHELL_CONTEXT "${ANV_OPTIONS_KEY}" "StartMenuShortcut"
        ${IfNot} ${Errors}
        ${AndIf} $0 = 0
          StrCpy $anvStartMenu 0
        ${EndIf}
      ${Else}
        ; No saved choices. If an older version (0.2.0 or earlier) is installed, it created
        ; both shortcuts: keep only the ones the user has not deleted since. This runs before
        ; the old uninstaller removes them.
        ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
        ${If} $0 != ""
          !insertmacro setLinkVars
          ${IfNot} ${FileExists} "$oldDesktopLink"
            StrCpy $anvDesktop 0
          ${EndIf}
          ${IfNot} ${FileExists} "$oldStartMenuLink"
            StrCpy $anvStartMenu 0
          ${EndIf}
        ${EndIf}
      ${EndIf}
      ClearErrors

      ; electron-builder's --no-desktop-shortcut flag still wins.
      ${If} ${isNoDesktopShortcut}
        StrCpy $anvDesktop 0
      ${EndIf}
    FunctionEnd

    Function anvOptionsPageCreate
      ; Auto-update (--updated) skips the directory page too; keep the remembered choices.
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      Call anvLoadOptions

      !insertmacro MUI_HEADER_TEXT "$(anvOptTitle)" "$(anvOptSubtitle)"

      nsDialogs::Create 1018
      Pop $anvDialog
      ${If} $anvDialog == error
        Abort
      ${EndIf}

      ${NSD_CreateCheckbox} 0 0 100% 12u "$(anvOptDesktop)"
      Pop $anvCbDesktop
      ${If} $anvDesktop == 1
        ${NSD_Check} $anvCbDesktop
      ${EndIf}
      ${NSD_OnClick} $anvCbDesktop anvOptionsChanged

      ${NSD_CreateCheckbox} 0 18u 100% 12u "$(anvOptStartMenu)"
      Pop $anvCbStartMenu
      ${If} $anvStartMenu == 1
        ${NSD_Check} $anvCbStartMenu
      ${EndIf}
      ${NSD_OnClick} $anvCbStartMenu anvOptionsChanged

      ${NSD_CreateCheckbox} 0 42u 100% 12u "$(anvOptOpenPdf)"
      Pop $anvCbOpenPdf
      ${If} $anvOpenPdf == 1
        ${NSD_Check} $anvCbOpenPdf
      ${EndIf}
      ${NSD_OnClick} $anvCbOpenPdf anvOptionsChanged

      ${NSD_CreateLabel} 12u 56u -12u 36u "$(anvOptOpenPdfNote)"
      Pop $0

      nsDialogs::Show
    FunctionEnd

    ; Saved on every click, so Back/Next keeps the state.
    Function anvOptionsChanged
      Pop $0
      StrCpy $anvDesktop 0
      ${NSD_GetState} $anvCbDesktop $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $anvDesktop 1
      ${EndIf}
      StrCpy $anvStartMenu 0
      ${NSD_GetState} $anvCbStartMenu $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $anvStartMenu 1
      ${EndIf}
      StrCpy $anvOpenPdf 0
      ${NSD_GetState} $anvCbOpenPdf $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $anvOpenPdf 1
      ${EndIf}
    FunctionEnd

    ; Runs after the user closes the finish page (never for silent installs).
    Function .onInstSuccess
      ${If} $anvOpenPdf == 1
      ${AndIfNot} ${Silent}
        ; ?registeredAppUser / ?registeredAppMachine (value name under RegisteredApplications)
        ; opens the app's own Default apps page on Windows 11 with the 2023-04 update or later;
        ; older Windows 11 builds ignore the parameter and show the Default apps list.
        ; Windows 10 gets the plain Default apps page.
        ${If} ${AtLeastBuild} 22000
          ${If} $installMode == "all"
            StrCpy $0 "ms-settings:defaultapps?registeredAppMachine=${ANV_REGISTERED_NAME_URI}"
          ${Else}
            StrCpy $0 "ms-settings:defaultapps?registeredAppUser=${ANV_REGISTERED_NAME_URI}"
          ${EndIf}
        ${Else}
          StrCpy $0 "ms-settings:defaultapps"
        ${EndIf}
        ; As the logged-in user even if the installer was elevated for a per-machine install.
        ${StdUtils.ExecShellAsUser} $1 "$0" "open" ""
      ${EndIf}
    FunctionEnd

  !endif
!macroend

; ---------------------------------------------------------------------------------------------

!macro customInit
  Call anvLoadOptions
  Call anvDetectInstalled
!macroend

!macro customPageAfterChangeDir
  Page custom anvOptionsPageCreate
!macroend

; In the install section, after files, registry info and electron-builder's file associations.
!macro customInstall
  ; $keepShortcuts is "true" only for an auto-update (--updated) whose old uninstaller kept the
  ; shortcuts: leave them as they are. Otherwise the old version's uninstaller has already
  ; removed its shortcuts, so create exactly the checked ones.
  ${If} $keepShortcuts == "false"
    ${If} $anvStartMenu == 1
      !ifdef MENU_FILENAME
        CreateDirectory "$SMPROGRAMS\${MENU_FILENAME}"
      !endif
      ; Delete first: overwriting "ANVECON PDF.lnk" in place would keep the old name's case.
      Delete "$newStartMenuLink"
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
      ; Same as electron-builder: the finish page starts the app through the Start menu link.
      StrCpy $launchLink "$newStartMenuLink"
    ${ElseIf} ${FileExists} "$newStartMenuLink"
      WinShell::UninstShortcut "$newStartMenuLink"
      Delete "$newStartMenuLink"
      !ifdef MENU_FILENAME
        RMDir "$SMPROGRAMS\${MENU_FILENAME}"
      !endif
    ${EndIf}

    ${If} $anvDesktop == 1
      Delete "$newDesktopLink"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${ElseIf} ${FileExists} "$newDesktopLink"
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${EndIf}
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  ${EndIf}

  WriteRegDWORD SHELL_CONTEXT "${ANV_OPTIONS_KEY}" "DesktopShortcut" $anvDesktop
  WriteRegDWORD SHELL_CONTEXT "${ANV_OPTIONS_KEY}" "StartMenuShortcut" $anvStartMenu

  ; Always: list the app in Default apps (Settings) as a .pdf handler. This does not change
  ; the default; it is what the registeredApp* Settings URI and the user's choice need.
  WriteRegStr SHELL_CONTEXT "${ANV_CAPS_KEY}" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "${ANV_CAPS_KEY}" "ApplicationDescription" "PDF viewer and editor"
  WriteRegStr SHELL_CONTEXT "${ANV_CAPS_KEY}" "ApplicationIcon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "${ANV_CAPS_KEY}\FileAssociations" ".pdf" "${ANV_PDF_PROGID}"
  ; Delete first so a value written as "ANVECON PDF" by 0.5.0 and earlier gets the new spelling.
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${ANV_REGISTERED_NAME}"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${ANV_REGISTERED_NAME}" "${ANV_CAPS_KEY}"
  ; SHCNE_ASSOCCHANGED, SHCNF_FLUSH
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0x1000, i 0, i 0)'
!macroend

; In the uninstall section, after setLinkVars and before the files are removed. Also runs when
; a newer installer removes this version first (with --updated).
!macro customUnInstall
  ; Remove both shortcuts whether or not they were created (Delete ignores missing files).
  ; --keep-shortcuts (auto-update only) keeps them, as electron-builder does.
  ${IfNot} ${isKeepShortcuts}
    WinShell::UninstShortcut "$oldDesktopLink"
    Delete "$oldDesktopLink"
    WinShell::UninstShortcut "$oldStartMenuLink"
    Delete "$oldStartMenuLink"
    ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MenuDirectory
    ${If} $R1 != ""
      RMDir "$SMPROGRAMS\$R1"
    ${EndIf}
  ${EndIf}

  ; A real uninstall forgets everything; an upgrade keeps the remembered choices for the new
  ; installer (which rewrites the registration anyway).
  ${IfNot} ${isUpdated}
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${ANV_REGISTERED_NAME}"
    DeleteRegKey SHELL_CONTEXT "${ANV_APP_KEY}"
  ${EndIf}
!macroend
