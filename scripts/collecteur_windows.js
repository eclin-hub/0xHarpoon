// Lanceur de la tache planifiee : aucune fenetre, code de sortie de node rendu au Planificateur (conhost --headless le perd).
// wscript.exe //B //E:JScript scripts\collecteur_windows.js "C:\Program Files\nodejs\node.exe"
var node = WScript.Arguments(0), cmd = WScript.Arguments.length > 1 ? WScript.Arguments(1) : "collect", root = WScript.ScriptFullName.replace(/\\scripts\\[^\\]+$/, "");
var sh = new ActiveXObject("WScript.Shell"); sh.CurrentDirectory = root;
WScript.Quit(sh.Run('"' + node + '" "' + root + '\\scripts\\agentic_lab.mjs" ' + cmd, 0, true));
