param(
    [string]$Voice = 'Microsoft David Desktop',
    [int]$Rate = -2
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$spec = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'narration.json') | ConvertFrom-Json
$audioDir = Join-Path $PSScriptRoot 'audio'
New-Item -ItemType Directory -Force -Path $audioDir | Out-Null
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $synth.SelectVoice($spec.voice)
    $synth.Rate = [int]$spec.rate
    $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
        22050,
        [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
        [System.Speech.AudioFormat.AudioChannel]::Mono
    )
    foreach ($beat in $spec.beats) {
        $path = Join-Path $audioDir ($beat.id + '.wav')
        $synth.SetOutputToWaveFile($path, $format)
        $synth.Speak($beat.text)
        Write-Output ($beat.id + ' -> ' + $path)
    }
    $synth.SetOutputToNull()
} finally {
    $synth.Dispose()
}
