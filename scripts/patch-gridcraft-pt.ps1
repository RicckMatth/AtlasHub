param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference = 'Stop'

$input = Join-Path $Root 'crates/formula/src/input.rs'
$text = Get-Content -Raw -Encoding UTF8 $input
$text = $text.Replace("    Pl,`n}", "    Pl,`n    Pt,`n}")
$text = $text.Replace("mod pl;`n", "mod pl;`nmod pt;`n")
$text = $text.Replace("            Self::Pl => pl::FUNCTIONS,`n", "            Self::Pl => pl::FUNCTIONS,`n            Self::Pt => pt::FUNCTIONS,`n")
$text = $text.Replace("            Self::Pl => (\"PRAWDA\", \"FAŁSZ\"),`n", "            Self::Pl => (\"PRAWDA\", \"FAŁSZ\"),`n            Self::Pt => (\"VERDADEIRO\", \"FALSO\"),`n")
Set-Content -Path $input -Value $text -Encoding UTF8

$i18n = Join-Path $Root 'crates/ui-egui/src/i18n.rs'
$text = Get-Content -Raw -Encoding UTF8 $i18n
$text = $text.Replace("            Self::Pl => gridcraft_engine::formula::FormulaLocale::Pl,`n", "            Self::Pl => gridcraft_engine::formula::FormulaLocale::Pl,`n            Self::PtBr => gridcraft_engine::formula::FormulaLocale::Pt,`n")
Set-Content -Path $i18n -Value $text -Encoding UTF8

$pt = @'
//! Brazilian Portuguese formula aliases used at the formula-bar boundary.
//! Stored XLSX formulas remain canonical English, as required by the file format.
pub static FUNCTIONS: &[(&str, &str)] = &[
    ("SUM", "SOMA"), ("AVERAGE", "MÉDIA"), ("IF", "SE"), ("COUNT", "CONT.NÚM"),
    ("COUNTA", "CONT.VALORES"), ("COUNTBLANK", "CONT.VAZIO"), ("SUMIF", "SOMASE"),
    ("SUMIFS", "SOMASES"), ("COUNTIF", "CONT.SE"), ("COUNTIFS", "CONT.SES"),
    ("AVERAGEIF", "MÉDIASE"), ("AVERAGEIFS", "MÉDIASES"), ("VLOOKUP", "PROCV"),
    ("XLOOKUP", "PROCX"), ("HLOOKUP", "PROCH"), ("INDEX", "ÍNDICE"),
    ("MATCH", "CORRESP"), ("XMATCH", "CORRESPX"), ("FILTER", "FILTRO"),
    ("SORT", "CLASSIFICAR"), ("SORTBY", "ORDENARPOR"), ("UNIQUE", "ÚNICO"),
    ("SEQUENCE", "SEQUÊNCIA"), ("TRANSPOSE", "TRANSPOR"), ("TODAY", "HOJE"),
    ("NOW", "AGORA"), ("DATE", "DATA"), ("DAY", "DIA"), ("MONTH", "MÊS"),
    ("YEAR", "ANO"), ("HOUR", "HORA"), ("MINUTE", "MINUTO"), ("SECOND", "SEGUNDO"),
    ("MAX", "MÁXIMO"), ("MIN", "MÍNIMO"), ("MEDIAN", "MED"), ("LARGE", "MAIOR"),
    ("SMALL", "MENOR"), ("ROUND", "ARRED"), ("ROUNDUP", "ARREDONDAR.PARA.CIMA"),
    ("ROUNDDOWN", "ARREDONDAR.PARA.BAIXO"), ("INT", "INT"), ("MOD", "MOD"),
    ("ABS", "ABS"), ("POWER", "POTÊNCIA"), ("SQRT", "RAIZ"), ("RAND", "ALEATÓRIO"),
    ("RANDBETWEEN", "ALEATÓRIOENTRE"), ("AND", "E"), ("OR", "OU"), ("NOT", "NÃO"),
    ("XOR", "OU.X"), ("IFERROR", "SEERRO"), ("IFNA", "SE.NÃO.DISP"),
    ("CONCAT", "CONCAT"), ("TEXTJOIN", "UNIRTEXTO"), ("LEFT", "ESQUERDA"),
    ("RIGHT", "DIREITA"), ("MID", "EXT.TEXTO"), ("LEN", "NÚM.CARACT"),
    ("TRIM", "ARRUMAR"), ("UPPER", "MAIÚSCULA"), ("LOWER", "MINÚSCULA"),
    ("PROPER", "PRI.MAIÚSCULA"), ("SUBSTITUTE", "SUBSTITUIR"), ("REPLACE", "SUBSTITB"),
    ("FIND", "LOCALIZAR"), ("SEARCH", "PROCURAR"), ("EXACT", "EXATO"),
    ("VALUE", "VALOR"), ("TEXT", "TEXTO"), ("PMT", "PGTO"), ("PV", "VP"),
    ("FV", "VF"), ("NPV", "VPL"), ("IRR", "TIR"),
];
'@
Set-Content -Path (Join-Path $Root 'crates/formula/src/pt.rs') -Value $pt -Encoding UTF8

# The application is presented by Atlas Hub as Planilhas Atlas while keeping the upstream
# license files and engine attribution intact.
$channel = Join-Path $Root 'crates/ui-egui/src/channel.rs'
$text = Get-Content -Raw -Encoding UTF8 $channel
$text = $text.Replace('"GridCraft Nightly"', '"Planilhas Atlas Nightly"').Replace('"GridCraft"', '"Planilhas Atlas"')
Set-Content -Path $channel -Value $text -Encoding UTF8

$main = Join-Path $Root 'apps/gridcraft/src/main.rs'
$text = Get-Content -Raw -Encoding UTF8 $main
$text = $text.Replace('format!("GridCraft {}",', 'format!("Planilhas Atlas {}",')
Set-Content -Path $main -Value $text -Encoding UTF8
