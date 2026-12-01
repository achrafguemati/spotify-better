' Smart Spotify + Spicetify Launcher (windowless wscript.exe wrapper)
Option Explicit

Dim shell, fso, appData, localAppData, spotifyDir, spotifyExe
Dim spicetifyDir, configFile, backupDir, psUpdater, logFile, scriptDir
Dim dryRun, passArgs, i, arg

Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

appData = shell.ExpandEnvironmentStrings("%APPDATA%")
localAppData = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
spotifyDir = appData & "\Spotify"
spotifyExe = spotifyDir & "\Spotify.exe"
spicetifyDir = appData & "\spicetify"
configFile = spicetifyDir & "\config-xpui.ini"
backupDir = spicetifyDir & "\Backup"
psUpdater = spicetifyDir & "\SpotUpdate.ps1"
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
If Not fso.FileExists(psUpdater) Then
    If fso.FileExists(scriptDir & "\SpotUpdate.ps1") Then
        psUpdater = scriptDir & "\SpotUpdate.ps1"
    End If
End If
logFile = spicetifyDir & "\spotupdate.log"

dryRun = False
passArgs = ""
For i = 0 To WScript.Arguments.Count - 1
    arg = WScript.Arguments(i)
    If LCase(arg) = "--dry-run" Then
        dryRun = True
    Else
        passArgs = passArgs & " """ & Replace(arg, """", """""") & """"
    End If
Next

If Not fso.FileExists(spotifyExe) Then
    WriteLog "ERROR", "Spotify.exe not found at " & spotifyExe
    If Not dryRun Then
        MsgBox "Spotify.exe was not found at:" & vbCrLf & spotifyExe, vbCritical, "Spotify Smart Launcher"
    End If
    WScript.Quit 1
End If

Dim issueReason
issueReason = CheckPatchHealth()

If issueReason = "" Then
    If dryRun Then
        WriteLog "INFO", "SpotLauncher dry-run: HEALTHY (no repair needed)."
        WScript.Quit 0
    End If

    Dim pendingUpdateJson, wasRunning
    pendingUpdateJson = localAppData & "\Spotify\Update\update.json"
    wasRunning = IsSpotifyRunning()

    LaunchSpotify

    If (Not wasRunning) And fso.FileExists(pendingUpdateJson) Then
        WriteLog "INFO", "Pending Spotify update detected; monitoring update completion..."
        Dim waitedSec
        waitedSec = 0
        Do While waitedSec < 60
            WScript.Sleep 1000
            waitedSec = waitedSec + 1
            If (Not fso.FileExists(pendingUpdateJson)) And (Not IsInstallerRunning()) Then
                Exit Do
            End If
        Loop
        WScript.Sleep 2500
        issueReason = CheckPatchHealth()
        If issueReason <> "" Then
            WriteLog "WARN", "Spotify update wiped Spicetify (" & issueReason & "); repairing automatically..."
            If fso.FileExists(psUpdater) And (ResolveSpicetifyPath() <> "") Then
                Dim updCmd, updRc
                updCmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psUpdater & """ -RepairOnly -AllowRestart"
                updRc = shell.Run(updCmd, 0, True)
                If updRc = 0 Then
                    WriteLog "SUCCESS", "Post-update automatic Spicetify recovery succeeded; restarting Spotify."
                    LaunchSpotify
                Else
                    WriteLog "ERROR", "Post-update Spicetify recovery failed with exit code " & updRc
                End If
            End If
        End If
    End If

    WScript.Quit 0
End If

' Recovery needed
WriteLog "WARN", "SpotLauncher detected Spicetify needs repair (" & issueReason & ")."

If Not fso.FileExists(psUpdater) Then
    WriteLog "ERROR", "Missing updater script: " & psUpdater
    If dryRun Then WScript.Quit 11
    If MsgBox("Spicetify needs repair (" & issueReason & "), but SpotUpdate.ps1 is missing:" & vbCrLf & psUpdater & vbCrLf & vbCrLf & "Launch Spotify without Spicetify?", vbYesNo + vbExclamation, "Spotify Smart Launcher") = vbYes Then
        LaunchSpotify
    End If
    WScript.Quit 1
End If

Dim spicetifyExe
spicetifyExe = ResolveSpicetifyPath()
If spicetifyExe = "" Then
    WriteLog "ERROR", "spicetify.exe not found in PATH or %LOCALAPPDATA%\spicetify."
    If dryRun Then WScript.Quit 12
    If MsgBox("Spicetify CLI was not found on this system." & vbCrLf & "Run SpotUpdate.bat to reinstall it, or click Yes to launch Spotify anyway.", vbYesNo + vbExclamation, "Spotify Smart Launcher") = vbYes Then
        LaunchSpotify
    End If
    WScript.Quit 1
End If

If dryRun Then
    WriteLog "INFO", "SpotLauncher dry-run: NEEDS_REPAIR (" & issueReason & ")."
    WScript.Quit 10
End If

If IsSpotifyRunning() Then
    Dim choice
    choice = MsgBox("Spotify appears to have updated and Spicetify is currently inactive (" & issueReason & ")." & vbCrLf & vbCrLf & "Close Spotify and automatically repair Spicetify now?", vbYesNo + vbQuestion, "Spotify Smart Launcher")
    If choice <> vbYes Then
        WriteLog "INFO", "User declined closing running Spotify for repair; focusing Spotify."
        LaunchSpotify
        WScript.Quit 0
    End If
End If

Dim psCmd, rc
psCmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psUpdater & """ -RepairOnly -AllowRestart"
WriteLog "INFO", "Running silent Spicetify recovery via SpotUpdate.ps1..."
rc = shell.Run(psCmd, 0, True)

If rc = 0 Then
    WriteLog "SUCCESS", "Silent Spicetify recovery succeeded; starting Spotify."
    LaunchSpotify
    WScript.Quit 0
Else
    WriteLog "ERROR", "Silent Spicetify recovery failed with exit code " & rc
    If MsgBox("Spicetify recovery failed (exit code " & rc & ")." & vbCrLf & "Details logged to: " & logFile & vbCrLf & vbCrLf & "Launch Spotify anyway?", vbYesNo + vbExclamation, "Spotify Smart Launcher") = vbYes Then
        LaunchSpotify
    End If
    WScript.Quit rc
End If

Sub LaunchSpotify()
    Dim cmd
    shell.CurrentDirectory = spotifyDir
    cmd = """" & spotifyExe & """" & passArgs
    shell.Run cmd, 1, False
End Sub

Function CheckPatchHealth()
    Dim reasons
    reasons = ""

    If Not fso.FileExists(configFile) Then
        CheckPatchHealth = "missing_config"
        Exit Function
    End If
    If Not fso.FolderExists(backupDir) Then
        reasons = AppendReason(reasons, "missing_backup_dir")
    End If

    Dim spotVer, cfgText, backupVer
    spotVer = Trim(fso.GetFileVersion(spotifyExe))
    cfgText = ReadAllTextSimple(configFile)
    backupVer = GetIniValue(cfgText, "Backup", "version")

    If spotVer = "" Or backupVer = "" Then
        reasons = AppendReason(reasons, "missing_version_info")
    ElseIf Left(backupVer, Len(spotVer)) <> spotVer Then
        reasons = AppendReason(reasons, "spotify_version_changed:" & backupVer & "->" & spotVer)
    End If

    Dim xpuiHtml, xpuiRestore, extRestore, mktExt
    xpuiHtml = spotifyDir & "\Apps\xpui\index.html"
    xpuiRestore = spotifyDir & "\Apps\xpui\extensions\marketplace-restore.js"
    extRestore = spicetifyDir & "\Extensions\marketplace-restore.js"
    mktExt = spicetifyDir & "\CustomApps\marketplace\extension.js"

    If Not fso.FileExists(xpuiHtml) Then
        reasons = AppendReason(reasons, "missing_xpui_index")
    Else
        Dim htmlText
        htmlText = ReadAllTextSimple(xpuiHtml)
        If InStr(1, htmlText, "spicetifyWrapper.js", vbTextCompare) = 0 Then
            reasons = AppendReason(reasons, "xpui_not_injected")
        End If
    End If

    If Not fso.FileExists(xpuiRestore) Then
        reasons = AppendReason(reasons, "missing_xpui_restore_js")
    End If
    If Not fso.FileExists(extRestore) Then
        reasons = AppendReason(reasons, "missing_ext_restore_js")
    End If
    If Not fso.FileExists(mktExt) Then
        reasons = AppendReason(reasons, "missing_marketplace")
    End If

    CheckPatchHealth = reasons
End Function

Function AppendReason(existing, item)
    If existing = "" Then
        AppendReason = item
    Else
        AppendReason = existing & ";" & item
    End If
End Function

Function ResolveSpicetifyPath()
    Dim localBin
    localBin = localAppData & "\spicetify\spicetify.exe"
    If fso.FileExists(localBin) Then
        ResolveSpicetifyPath = localBin
        Exit Function
    End If
    On Error Resume Next
    Dim wrc
    wrc = shell.Run("cmd /c where spicetify >nul 2>&1", 0, True)
    If Err.Number = 0 And wrc = 0 Then
        ResolveSpicetifyPath = "spicetify"
    Else
        ResolveSpicetifyPath = ""
    End If
    On Error GoTo 0
End Function

Function IsSpotifyRunning()
    IsSpotifyRunning = False
    On Error Resume Next
    Dim wmi, procs
    Set wmi = GetObject("winmgmts:{impersonationLevel=impersonate}!\\.\root\cimv2")
    If Err.Number = 0 Then
        Set procs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = 'Spotify.exe'")
        If Err.Number = 0 And procs.Count > 0 Then
            IsSpotifyRunning = True
        End If
    End If
    On Error GoTo 0
End Function

Function IsInstallerRunning()
    IsInstallerRunning = False
    On Error Resume Next
    Dim wmi, procs
    Set wmi = GetObject("winmgmts:{impersonationLevel=impersonate}!\\.\root\cimv2")
    If Err.Number = 0 Then
        Set procs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name LIKE 'spotify_installer%'")
        If Err.Number = 0 And procs.Count > 0 Then
            IsInstallerRunning = True
        End If
    End If
    On Error GoTo 0
End Function

Function ReadAllTextSimple(filePath)
    On Error Resume Next
    Dim stream, txt
    Set stream = fso.OpenTextFile(filePath, 1, False)
    If Err.Number = 0 Then
        txt = stream.ReadAll
        stream.Close
        ReadAllTextSimple = txt
    Else
        ReadAllTextSimple = ""
    End If
    On Error GoTo 0
End Function

Function GetIniValue(iniText, sectionName, keyName)
    GetIniValue = ""
    Dim lines, line, inSection, eqPos, k
    inSection = False
    lines = Split(Replace(iniText, vbCrLf, vbLf), vbLf)
    For Each line In lines
        line = Trim(line)
        If Left(line, 1) = "[" And Right(line, 1) = "]" Then
            inSection = (LCase(Trim(Mid(line, 2, Len(line) - 2))) = LCase(sectionName))
        ElseIf inSection And InStr(line, "=") > 0 Then
            eqPos = InStr(line, "=")
            k = Trim(Left(line, eqPos - 1))
            If LCase(k) = LCase(keyName) Then
                GetIniValue = Trim(Mid(line, eqPos + 1))
                Exit Function
            End If
        End If
    Next
End Function

Sub WriteLog(level, msg)
    On Error Resume Next
    Dim ts, f
    ts = Year(Now) & "-" & Right("0" & Month(Now), 2) & "-" & Right("0" & Day(Now), 2) & " " & _
         Right("0" & Hour(Now), 2) & ":" & Right("0" & Minute(Now), 2) & ":" & Right("0" & Second(Now), 2)
    Set f = fso.OpenTextFile(logFile, 8, True)
    f.WriteLine "[" & ts & "] [" & level & "] " & msg
    f.Close
    On Error GoTo 0
End Sub
