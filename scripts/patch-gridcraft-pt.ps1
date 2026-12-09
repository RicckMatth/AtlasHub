param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference = 'Stop'

$lf = [char]10
$cr = [char]13

function Read-Normalized([string]$Path) {
    return (Get-Content -Raw -Encoding UTF8 $Path).Replace($cr + $lf, $lf)
}

function Replace-Required([string]$Source, [string]$Old, [string]$New, [string]$Label) {
    if (-not $Source.Contains($Old)) {
        throw "Nao foi possivel aplicar o patch de portugues em $Label"
    }
    return $Source.Replace($Old, $New)
}

$input = Join-Path $Root 'crates/formula/src/input.rs'
$text = Read-Normalized $input
$text = Replace-Required $text ("    Pl," + $lf + "}") ("    Pl," + $lf + "    Pt," + $lf + "}") "FormulaLocale"
$text = Replace-Required $text ("mod pl;" + $lf) ("mod pl;" + $lf + "mod pt;" + $lf) "modulos"
$text = Replace-Required $text ("            Self::Pl => pl::FUNCTIONS," + $lf) ("            Self::Pl => pl::FUNCTIONS," + $lf + "            Self::Pt => pt::FUNCTIONS," + $lf) "aliases"
$text = Replace-Required $text ("            Self::Pl => (""PRAWDA"", ""FAŁSZ"")," + $lf) ("            Self::Pl => (""PRAWDA"", ""FAŁSZ"")," + $lf + "            Self::Pt => (""VERDADEIRO"", ""FALSO"")," + $lf) "booleanos"
Set-Content -Path $input -Value $text -Encoding UTF8

$i18n = Join-Path $Root 'crates/ui-egui/src/i18n.rs'
$text = Read-Normalized $i18n
$text = Replace-Required $text ("            Self::Pl => gridcraft_engine::formula::FormulaLocale::Pl," + $lf) ("            Self::Pl => gridcraft_engine::formula::FormulaLocale::Pl," + $lf + "            Self::PtBr => gridcraft_engine::formula::FormulaLocale::Pt," + $lf) "idioma pt-BR"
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
Set-Content -Path (Join-Path $Root 'crates/formula/src/input/pt.rs') -Value $pt -Encoding UTF8

# The application is presented by Atlas Hub as Planilhas Atlas while keeping the upstream
# license files and engine attribution intact.
$channel = Join-Path $Root 'crates/ui-egui/src/channel.rs'
$text = Read-Normalized $channel
$text = $text.Replace('"GridCraft Nightly"', '"Planilhas Atlas Nightly"').Replace('"GridCraft"', '"Planilhas Atlas"')
Set-Content -Path $channel -Value $text -Encoding UTF8

$main = Join-Path $Root 'apps/gridcraft/src/main.rs'
$text = Read-Normalized $main
$text = $text.Replace('format!("GridCraft {}",', 'format!("Planilhas Atlas {}",')
Set-Content -Path $main -Value $text -Encoding UTF8
