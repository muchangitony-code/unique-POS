"use strict";
const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const HOST = "127.0.0.1";
const PORT = Number(process.env.UNIQUEPOS_PRINT_PORT || 17890);
const AGENT_VERSION = "2.0.2";
const CONFIG_DIR = process.env.APPDATA ? path.join(process.env.APPDATA, "UniquePOS") : path.join(os.homedir(), ".uniquepos");
const CONFIG_FILE = path.join(CONFIG_DIR, "thermal-printer.json");

function loadConfig() { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch { return {}; } }
function saveConfig(config) { fs.mkdirSync(CONFIG_DIR, { recursive: true }); fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf8"); }
function json(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": data.length, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true" });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => { raw += chunk; if (raw.length > 1024 * 1024) req.destroy(new Error("Request too large")); });
    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}
function escPosInit() { return Buffer.from([0x1b, 0x40]); }
function escPosAlignLeft() { return Buffer.from([0x1b, 0x61, 0x00]); }
function escPosCut() { return Buffer.from([0x1d, 0x56, 0x00]); }
function text(s) { return Buffer.from(String(s ?? "").replace(/\r/g, "") + "\n", "latin1"); }
function wrapLine(value, width) {
  const source = String(value ?? "").replace(/\t/g, " | ").replace(/\s+$/g, "");
  if (!source) return [""];
  const out = [];
  let rest = source;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(" ", width);
    if (cut < Math.floor(width * 0.55)) cut = width;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  out.push(rest);
  return out;
}
function htmlTextToEscPos(receiptText, width = 48) {
  const lines = String(receiptText || "").split(/\n+/).map(line => line.replace(/[\u200B-\u200D\uFEFF]/g, "").trim()).filter(Boolean);
  const chunks = [escPosInit(), escPosAlignLeft()];
  for (const line of lines) for (const part of wrapLine(line, width)) chunks.push(text(part));
  chunks.push(text(""), text(""), escPosCut());
  return Buffer.concat(chunks);
}
function powershell(script, env = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      {
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, ...env }
      },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr || error.message));
        else resolve(stdout.trim());
      }
    );
  });
}
async function listWindowsPrinters() {
  if (process.platform !== "win32") return [];
  // Get-Printer returns the actual Windows spooler queue names accepted by OpenPrinter.
  // Win32_Printer can expose stale/legacy WMI entries that are not valid spooler queues.
  const script = `
$ErrorActionPreference = 'Stop'
$defaultName = (Get-CimInstance Win32_Printer | Where-Object { $_.Default -eq $true } | Select-Object -First 1 -ExpandProperty Name)
$queues = @(Get-Printer | Select-Object Name,DriverName,PortName,PrinterStatus,Shared,ShareName)
ConvertTo-Json -InputObject @($queues | ForEach-Object {
  [pscustomobject]@{
    Name = [string]$_.Name
    DriverName = [string]$_.DriverName
    PortName = [string]$_.PortName
    PrinterStatus = [int]$_.PrinterStatus
    Shared = [bool]$_.Shared
    ShareName = [string]$_.ShareName
    Default = ([string]$_.Name -ieq [string]$defaultName)
    WorkOffline = $false
  }
}) -Compress
`;
  const raw = await powershell(script);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.map(p => ({
    name: String(p.Name || ""),
    driverName: String(p.DriverName || ""),
    portName: String(p.PortName || ""),
    isDefault: Boolean(p.Default),
    offline: Boolean(p.WorkOffline),
    status: Number(p.PrinterStatus || 0)
  })).filter(p => p.name);
}
async function printWindowsRaw(printerName, data) {
  if (process.platform !== "win32") throw new Error("Windows printer output is only available on Windows.");

  const dataFile = path.join(os.tmpdir(), `uniquepos-receipt-${process.pid}-${Date.now()}.bin`);
  fs.writeFileSync(dataFile, data);

  const script = `
$ErrorActionPreference = 'Stop'
$requestedName = [Environment]::GetEnvironmentVariable('UNIQUEPOS_PRINTER_NAME')
$dataFile = [Environment]::GetEnvironmentVariable('UNIQUEPOS_PRINT_DATA_FILE')
if (-not (Test-Path -LiteralPath $dataFile -PathType Leaf)) { throw "Receipt data file was not found." }

$printers = @(Get-Printer)
$physicalPrinters = @($printers | Where-Object {
  $_.Name -notmatch '(?i)Microsoft Print to PDF|Microsoft XPS|OneNote|Fax|Send to OneNote'
})
$printer = $null

if ($requestedName) {
  $printer = $physicalPrinters | Where-Object {
    ([string]$_.Name).Trim() -ieq $requestedName.Trim()
  } | Select-Object -First 1
}
if (-not $printer) {
  $defaultName = (Get-CimInstance Win32_Printer | Where-Object { $_.Default -eq $true } | Select-Object -First 1 -ExpandProperty Name)
  $printer = $physicalPrinters | Where-Object { ([string]$_.Name).Trim() -ieq ([string]$defaultName).Trim() } | Select-Object -First 1
}
if (-not $printer) {
  $printer = $physicalPrinters | Where-Object { $_.Name -match '(?i)xprinter|thermal|receipt|pos' } | Select-Object -First 1
}
if (-not $printer -and $physicalPrinters.Count -eq 1) { $printer = $physicalPrinters[0] }
if (-not $printer) {
  $available = ($physicalPrinters | ForEach-Object { [string]$_.Name }) -join '; '
  throw "Could not resolve a physical printer queue. Available queues: $available"
}

$resolvedName = [string]$printer.Name
$receiptBytes = [System.IO.File]::ReadAllBytes($dataFile)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class UniquePosRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public class DOCINFO {
    public string pDocName;
    public string pOutputFile;
    public string pDataType;
  }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern int StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern int StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, int dwCount, out int dwWritten);
  public static void Send(string printer, byte[] bytes) {
    IntPtr handle;
    if (!OpenPrinter(printer, out handle, IntPtr.Zero))
      throw new Exception("OpenPrinter failed for '" + printer + "': " + Marshal.GetLastWin32Error());
    try {
      var doc = new DOCINFO { pDocName = "UniquePOS Receipt", pDataType = "RAW" };
      if (StartDocPrinter(handle, 1, doc) == 0)
        throw new Exception("StartDocPrinter failed: " + Marshal.GetLastWin32Error());
      try {
        if (StartPagePrinter(handle) == 0)
          throw new Exception("StartPagePrinter failed: " + Marshal.GetLastWin32Error());
        try {
          int written;
          if (!WritePrinter(handle, bytes, bytes.Length, out written) || written != bytes.Length)
            throw new Exception("WritePrinter failed: " + Marshal.GetLastWin32Error() + "; bytes written " + written + "/" + bytes.Length);
        } finally { EndPagePrinter(handle); }
      } finally { EndDocPrinter(handle); }
    } finally { ClosePrinter(handle); }
  }
}
'@
[UniquePosRawPrinter]::Send($resolvedName, $receiptBytes)
Write-Output $resolvedName
`;

  try {
    return await powershell(script, {
      UNIQUEPOS_PRINTER_NAME: String(printerName || ""),
      UNIQUEPOS_PRINT_DATA_FILE: dataFile
    });
  } finally {
    try { fs.unlinkSync(dataFile); } catch {}
  }
}
async function printWindowsText(printerName, receiptText) {
  if (process.platform !== "win32") throw new Error("Windows printer output is only available on Windows.");

  const dataFile = path.join(os.tmpdir(), `uniquepos-receipt-text-${process.pid}-${Date.now()}.txt`);
  fs.writeFileSync(dataFile, String(receiptText ?? ""), "utf8");

  const script = `
$ErrorActionPreference = 'Stop'
$requestedName = [Environment]::GetEnvironmentVariable('UNIQUEPOS_PRINTER_NAME')
$dataFile = [Environment]::GetEnvironmentVariable('UNIQUEPOS_PRINT_TEXT_FILE')
if (-not (Test-Path -LiteralPath $dataFile -PathType Leaf)) { throw "Receipt text file was not found." }
$printer = Get-Printer -Name $requestedName -ErrorAction Stop
$receiptText = [System.IO.File]::ReadAllText($dataFile, [System.Text.Encoding]::UTF8)
if ([string]::IsNullOrWhiteSpace($receiptText)) { throw "Receipt text is empty." }
$receiptText | Out-Printer -Name $printer.Name
Write-Output $printer.Name
`;

  try {
    return await powershell(script, {
      UNIQUEPOS_PRINTER_NAME: String(printerName || ""),
      UNIQUEPOS_PRINT_TEXT_FILE: dataFile
    });
  } finally {
    try { fs.unlinkSync(dataFile); } catch {}
  }
}

function printNetwork(host, port, data) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port: Number(port) || 9100 });
    const timer = setTimeout(() => { socket.destroy(); reject(new Error("Printer connection timed out")); }, 7000);
    socket.on("connect", () => socket.end(data));
    socket.on("error", error => { clearTimeout(timer); reject(error); });
    socket.on("close", hadError => { clearTimeout(timer); hadError ? reject(new Error("Printer connection failed")) : resolve(); });
  });
}
async function printJob(job) {
  const config = loadConfig();
  const target = job.target || config.target || "windows-default";
  const data = job.rawBase64 ? Buffer.from(job.rawBase64, "base64") : htmlTextToEscPos(job.text || "", Number(job.columns) || 48);
  if (target === "network") {
    if (!job.host) throw new Error("Network printer IP/host is required");
    await printNetwork(job.host, job.port || 9100, data);
    saveConfig({ ...config, target: "network", host: job.host, port: Number(job.port || 9100) });
    return null;
  }
  let printerName = job.printerName || config.printerName;
  if (!printerName) {
    const printers = await listWindowsPrinters();
    printerName = printers.find(p => p.isDefault)?.name || printers[0]?.name;
  }
  if (!printerName) throw new Error("No Windows printer found. Install the thermal printer driver first.");
  // Send all Windows thermal receipts as RAW ESC/POS. Out-Printer uses a
  // fixed Windows document page and can feed hundreds of millimetres of blank paper.
  // RAW output preserves the receipt length and executes the ESC/POS cut command.
  const resolvedPrinterName = await printWindowsRaw(printerName, data);
  const finalPrinterName = resolvedPrinterName || printerName;
  saveConfig({ ...config, target: "windows", printerName: finalPrinterName });
  return finalPrinterName;
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return json(res, 204, {});
  try {
    if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true, service: "UniquePOS Thermal Print Agent", version: AGENT_VERSION, port: PORT });
    if (req.method === "GET" && req.url === "/printers") return json(res, 200, { ok: true, version: AGENT_VERSION, printers: await listWindowsPrinters(), config: loadConfig() });
    if (req.method === "POST" && req.url === "/print") { const job = await readBody(req); const printerName = await printJob(job); return json(res, 200, { ok: true, printerName, message: "Receipt sent to printer." }); }
    if (req.method === "POST" && req.url === "/config") { const body = await readBody(req); saveConfig({ ...loadConfig(), ...body }); return json(res, 200, { ok: true, config: loadConfig() }); }
    return json(res, 404, { ok: false, error: "Not found" });
  } catch (error) {
    console.error("[thermal-agent]", error);
    return json(res, 500, { ok: false, error: error?.message || String(error) });
  }
});
server.listen(PORT, HOST, () => {
  console.log(`UniquePOS Thermal Print Agent listening on http://${HOST}:${PORT}`);
  console.log(`Config: ${CONFIG_FILE}`);
});
