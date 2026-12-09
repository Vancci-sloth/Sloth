; Lo propio del instalador de La Fábrica, que arma electron-builder (scripts/compilar.mjs) con NSIS. Instala para tu usuario,
; sin permisos de administrador, en %LOCALAPPDATA%\Programs\LaFabrica, donde estaba la 0.2, o en la carpeta que elijas (otro
; disco): tus videos (app\trabajo), tus hilos (app\data) y tus skills (app\skills) viven ahí y ninguna versión nueva los
; toca. En otro disco, la IA local, los agentes y las dependencias de los videos nacen también ahí (app\ia, app\piezas y
; app\modulos, `junto` en electron/mudanza.ts). Para mover lo de una Fábrica ya instalada: Opciones → Espacio en disco.

!ifndef BUILD_UNINSTALLER
  !define MUI_DIRECTORYPAGE_TEXT_TOP "Tus videos y la IA local (unos 5 a 10 GB) van con La Fábrica: si tu disco está lleno, elige otro. Si ya la tienes, se queda en su carpeta; para moverla, usa Opciones → Espacio en disco."
!endif

; Siempre solo para tu usuario, sin preguntar: para todos iría a Archivos de programa, donde La Fábrica no puede guardar tus
; videos ni tus hilos.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Después de elegir la carpeta. Siempre una que se llame La Fábrica: al desinstalar se borra lo que hay en ella, y eligiendo
; D:\ se borraría todo el disco. Si La Fábrica ya estaba instalada, no se deja cambiar: sus videos se quedarían allá.
!macro customPageAfterChangeDir
  Page custom carpetaSloth

  Function carpetaSloth
    Push $0
    Push $1
    ${GetFileName} $INSTDIR $0
    ${If} $0 != "LaFabrica"
      StrCpy $0 "LaFabrica"
      StrCpy $1 $INSTDIR "" -1
      ${If} $1 == "\"
        StrCpy $INSTDIR "$INSTDIR$0"
      ${Else}
        StrCpy $INSTDIR "$INSTDIR\$0"
      ${EndIf}
    ${EndIf}
    Pop $1
    Pop $0
    Abort
  FunctionEnd

  Function .onVerifyInstDir
    ${If} $perUserInstallationFolder == ""
    ${OrIf} $INSTDIR == $perUserInstallationFolder
      Return
    ${EndIf}
    Push $R9
    StrCpy $R9 "LaFabrica"
    ${If} "$INSTDIR\$R9" == $perUserInstallationFolder
    ${OrIf} "$INSTDIR$R9" == $perUserInstallationFolder
      Pop $R9
      Return
    ${EndIf}
    Pop $R9
    Abort
  FunctionEnd
!macroend

; Después de poner los archivos: lo que dejaba el instalador de antes de Electron (hasta la 0.2), su desinstalador, su
; entrada en «Aplicaciones instaladas» y la ventana WebView2. Anclar La Fábrica a la barra de tareas no se ofrece aquí: Windows
; solo deja pedirlo a la app que está al frente, y lo ofrece la bienvenida de La Fábrica.
!macro customInstall
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\La Fábrica"
  Delete "$INSTDIR\Desinstalar.exe"
  Delete "$INSTDIR\LEEME.txt"
  Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
  Delete "$INSTDIR\Microsoft.Web.WebView2.WinForms.dll"
  Delete "$INSTDIR\WebView2Loader.dll"
!macroend

; Al desinstalar de verdad (no para poner otra versión), el ancla se va con La Fábrica: si no, quedaría rota.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    ExecWait '"$INSTDIR\resources\ayudante.exe" --desanclar "$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${EndIf}
!macroend

; Quitar la versión instalada. Al actualizar (`--updated`) se va todo menos app\data, app\trabajo y app\skills (y app\ia,
; app\piezas y app\modulos, lo pesado de una instalada en otro disco); al
; desinstalar también se van las skills y los node_modules que comparten los videos (se rehacen solos), tus videos y tus
; hilos solo si dices que sí, y la IA local que bajó La Fábrica (el Python con torch y Whisper, 5 a 10 GB) si dices que sí.
!macro customRemoveFiles
  SetOutPath $TEMP
  FindFirst $0 $1 "$INSTDIR\*.*"
  ${DoWhile} $1 != ""
    ${If} $1 != "."
    ${AndIf} $1 != ".."
    ${AndIf} $1 != "app"
      RMDir /r "$INSTDIR\$1"
      Delete "$INSTDIR\$1"
    ${EndIf}
    FindNext $0 $1
  ${Loop}
  FindClose $0
  FindFirst $0 $1 "$INSTDIR\app\*.*"
  ${DoWhile} $1 != ""
    ${If} $1 != "."
    ${AndIf} $1 != ".."
    ${AndIf} $1 != "data"
    ${AndIf} $1 != "trabajo"
    ${AndIf} $1 != "skills"
    ${AndIf} $1 != "ia"
    ${AndIf} $1 != "piezas"
    ${AndIf} $1 != "modulos"
      RMDir /r "$INSTDIR\app\$1"
      Delete "$INSTDIR\app\$1"
    ${EndIf}
    FindNext $0 $1
  ${Loop}
  FindClose $0
  ${IfNot} ${isUpdated}
    RMDir /r "$INSTDIR\app\skills"
    ; Lo que se rehace solo, si nació aquí (instalada en otro disco).
    RMDir /r "$INSTDIR\app\modulos"
    RMDir /r "$INSTDIR\app\piezas"
    ; Los node_modules compartidos de los videos (skills/video-base/scripts/espacio.py y comun.py de El Diff).
    RMDir /r "$LOCALAPPDATA\sloth-modulos"
    RMDir /r "$LOCALAPPDATA\video-el-diff\modulos"
    ; En silencio (/S) no se pregunta, y se quedan.
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/S" $R1
    ${If} ${Errors}
      MessageBox MB_YESNO|MB_ICONQUESTION "¿Borrar también tus videos y tus hilos?$\n$\nSi dices que no, se quedan en $INSTDIR\app (carpetas «trabajo» y «data»)." IDNO quedan
        RMDir /r "$INSTDIR\app\trabajo"
        RMDir /r "$INSTDIR\app\data"
      quedan:
      ; La IA local: el Python que instaló La Fábrica (`*-sloth`, server/requisitos.ts) y sus modelos. Se vuelve a bajar.
      IfFileExists "$APPDATA\youtube\piezas\python\*.*" 0 sinIA
      MessageBox MB_YESNO|MB_ICONQUESTION "¿Borrar también la IA local que bajó La Fábrica (unos 5 a 10 GB)?$\n$\nSi vuelves a instalar La Fábrica, se baja otra vez." IDNO sinIA
        FindFirst $0 $1 "$APPDATA\youtube\piezas\python\*-sloth"
        ${DoWhile} $1 != ""
          RMDir /r "$APPDATA\youtube\piezas\python\$1"
          FindNext $0 $1
        ${Loop}
        FindClose $0
        RMDir /r "$APPDATA\youtube\modelos"
      sinIA:
    ${EndIf}
    RMDir "$INSTDIR\app"
    RMDir "$INSTDIR"
  ${EndIf}
!macroend
