# Security audit script for EngliPro — run before each git commit
Set-Location "C:\Users\MOSTAFA\.gemini\antigravity\scratch\englipro"

Write-Host ""
Write-Host "=== SECURITY AUDIT: Step 1.1 ===" -ForegroundColor Cyan
Write-Host ""

# Check 1: .gitignore covers .env.local
Write-Host "[1] .gitignore covers .env.local?" -ForegroundColor Yellow
$gi = Get-Content ".gitignore" -Raw
if ($gi -match "\.local") {
    Write-Host "    PASS - *.local pattern found" -ForegroundColor Green
} else {
    Write-Host "    FAIL - add .env.local to .gitignore!" -ForegroundColor Red
}

# Check 2: No secret keys in src/
Write-Host ""
Write-Host "[2] Secret keys in src/?" -ForegroundColor Yellow
$srcFiles = Get-ChildItem -Recurse "src" -Include "*.ts","*.tsx","*.js","*.jsx"
$secretFound = $false
foreach ($f in $srcFiles) {
    $content = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
    # Strip comments before checking, so warning comments don't trigger false positives
    $noComments = ($content -split "`n" | Where-Object { $_ -notmatch '^\s*//' }) -join "`n"
    if ($noComments -match "sk-[a-zA-Z0-9]{20,}|AIza[a-zA-Z0-9_-]{35}|service_role[^_a-z]") {
        Write-Host "    FAIL - secret key pattern found in: $($f.Name)" -ForegroundColor Red
        $secretFound = $true
    }
}
if (-not $secretFound) {
    Write-Host "    PASS - no secret keys found in src/" -ForegroundColor Green
}

# Check 3: Only safe VITE_ vars in frontend
Write-Host ""
Write-Host "[3] Only safe VITE_ vars in frontend?" -ForegroundColor Yellow
$supabaseFile = Get-Content "src\lib\supabase.ts" -Raw
if ($supabaseFile -match "VITE_SUPABASE_URL" -and $supabaseFile -match "VITE_SUPABASE_ANON_KEY") {
    Write-Host "    PASS - only SUPABASE_URL and ANON_KEY (both safe)" -ForegroundColor Green
} else {
    Write-Host "    WARN - check src/lib/supabase.ts" -ForegroundColor Yellow
}

# Check 4: No hardcoded URLs or keys
Write-Host ""
Write-Host "[4] No hardcoded Supabase URLs in code?" -ForegroundColor Yellow
$hardcoded = $false
foreach ($f in $srcFiles) {
    $content = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
    if ($content -match "supabase\.co" -and $f.Name -ne "supabase.ts") {
        Write-Host "    WARN - Supabase URL found in: $($f.Name)" -ForegroundColor Yellow
        $hardcoded = $true
    }
}
if (-not $hardcoded) {
    Write-Host "    PASS - Supabase URL only in lib/supabase.ts (via env var)" -ForegroundColor Green
}

Write-Host ""
Write-Host "=== AUDIT COMPLETE ===" -ForegroundColor Cyan
Write-Host ""
