"""Instrumenten-Universum und Handelszeiten.

Die Indexzugehörigkeiten sind kuratierte Stammdaten (Stand: Mitte 2026) und
können sich ändern. Sie lassen sich in den Einstellungen erweitern; Symbole, für
die keine Kurse mehr geliefert werden, werden automatisch deaktiviert.
Kurse, Kennzahlen und Nachrichten stammen ausschließlich aus den Datenquellen.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

SECTORS = {
    "tech": "Technologie",
    "fin": "Finanzen",
    "health": "Gesundheit",
    "ind": "Industrie",
    "cyc": "Zyklischer Konsum",
    "stap": "Basiskonsum",
    "energy": "Energie",
    "util": "Versorger",
    "mat": "Grundstoffe",
    "re": "Immobilien",
    "comm": "Kommunikation",
}
DEFENSIVE_SECTORS = {"Versorger", "Basiskonsum", "Gesundheit"}

# (Symbol, Name, Land, Sektor-Kürzel)
DAX = [
    ("ADS.DE", "adidas", "Deutschland", "cyc"), ("AIR.DE", "Airbus", "Frankreich", "ind"),
    ("ALV.DE", "Allianz", "Deutschland", "fin"), ("BAS.DE", "BASF", "Deutschland", "mat"),
    ("BAYN.DE", "Bayer", "Deutschland", "health"), ("BEI.DE", "Beiersdorf", "Deutschland", "stap"),
    ("BMW.DE", "BMW", "Deutschland", "cyc"), ("BNR.DE", "Brenntag", "Deutschland", "ind"),
    ("CBK.DE", "Commerzbank", "Deutschland", "fin"), ("CON.DE", "Continental", "Deutschland", "cyc"),
    ("DTG.DE", "Daimler Truck", "Deutschland", "ind"), ("DBK.DE", "Deutsche Bank", "Deutschland", "fin"),
    ("DB1.DE", "Deutsche Börse", "Deutschland", "fin"), ("DHL.DE", "DHL Group", "Deutschland", "ind"),
    ("DTE.DE", "Deutsche Telekom", "Deutschland", "comm"), ("EOAN.DE", "E.ON", "Deutschland", "util"),
    ("FRE.DE", "Fresenius", "Deutschland", "health"), ("FME.DE", "Fresenius Medical Care", "Deutschland", "health"),
    ("G1A.DE", "GEA Group", "Deutschland", "ind"), ("HNR1.DE", "Hannover Rück", "Deutschland", "fin"),
    ("HEI.DE", "Heidelberg Materials", "Deutschland", "mat"), ("HEN3.DE", "Henkel", "Deutschland", "stap"),
    ("IFX.DE", "Infineon", "Deutschland", "tech"), ("MBG.DE", "Mercedes-Benz", "Deutschland", "cyc"),
    ("MRK.DE", "Merck KGaA", "Deutschland", "health"), ("MTX.DE", "MTU Aero Engines", "Deutschland", "ind"),
    ("MUV2.DE", "Münchener Rück", "Deutschland", "fin"), ("P911.DE", "Porsche AG", "Deutschland", "cyc"),
    ("PAH3.DE", "Porsche SE", "Deutschland", "fin"), ("QIA.DE", "Qiagen", "Niederlande", "health"),
    ("RHM.DE", "Rheinmetall", "Deutschland", "ind"), ("RWE.DE", "RWE", "Deutschland", "util"),
    ("SAP.DE", "SAP", "Deutschland", "tech"), ("SRT3.DE", "Sartorius", "Deutschland", "health"),
    ("SIE.DE", "Siemens", "Deutschland", "ind"), ("ENR.DE", "Siemens Energy", "Deutschland", "ind"),
    ("SHL.DE", "Siemens Healthineers", "Deutschland", "health"), ("SY1.DE", "Symrise", "Deutschland", "mat"),
    ("VOW3.DE", "Volkswagen Vz.", "Deutschland", "cyc"), ("VNA.DE", "Vonovia", "Deutschland", "re"),
    ("ZAL.DE", "Zalando", "Deutschland", "cyc"), ("G24.DE", "Scout24", "Deutschland", "comm"),
]

MDAX = [
    ("AIXA.DE", "Aixtron", "Deutschland", "tech"), ("NDA.DE", "Aurubis", "Deutschland", "mat"),
    ("BC8.DE", "Bechtle", "Deutschland", "tech"), ("AFX.DE", "Carl Zeiss Meditec", "Deutschland", "health"),
    ("EVD.DE", "CTS Eventim", "Deutschland", "comm"), ("DHER.DE", "Delivery Hero", "Deutschland", "cyc"),
    ("LHA.DE", "Lufthansa", "Deutschland", "ind"), ("EVK.DE", "Evonik", "Deutschland", "mat"),
    ("FIE.DE", "Fielmann", "Deutschland", "cyc"), ("FRA.DE", "Fraport", "Deutschland", "ind"),
    ("FNTN.DE", "freenet", "Deutschland", "comm"), ("FPE3.DE", "Fuchs", "Deutschland", "mat"),
    ("GXI.DE", "Gerresheimer", "Deutschland", "health"), ("HAG.DE", "Hensoldt", "Deutschland", "ind"),
    ("HOT.DE", "Hochtief", "Deutschland", "ind"), ("BOSS.DE", "Hugo Boss", "Deutschland", "cyc"),
    ("JUN3.DE", "Jungheinrich", "Deutschland", "ind"), ("SDF.DE", "K+S", "Deutschland", "mat"),
    ("KBX.DE", "Knorr-Bremse", "Deutschland", "ind"), ("KRN.DE", "Krones", "Deutschland", "ind"),
    ("LXS.DE", "Lanxess", "Deutschland", "mat"), ("LEG.DE", "LEG Immobilien", "Deutschland", "re"),
    ("NEM.DE", "Nemetschek", "Deutschland", "tech"), ("NDX1.DE", "Nordex", "Deutschland", "ind"),
    ("PUM.DE", "Puma", "Deutschland", "cyc"), ("RAA.DE", "Rational", "Deutschland", "ind"),
    ("RDC.DE", "Redcare Pharmacy", "Niederlande", "stap"), ("R3NK.DE", "Renk", "Deutschland", "ind"),
    ("SIX2.DE", "Sixt", "Deutschland", "ind"), ("SAX.DE", "Ströer", "Deutschland", "comm"),
    ("TLX.DE", "Talanx", "Deutschland", "fin"), ("TMV.DE", "TeamViewer", "Deutschland", "tech"),
    ("TKA.DE", "thyssenkrupp", "Deutschland", "mat"), ("8TRA.DE", "Traton", "Deutschland", "ind"),
    ("UTDI.DE", "United Internet", "Deutschland", "comm"), ("WCH.DE", "Wacker Chemie", "Deutschland", "mat"),
    ("TEG.DE", "TAG Immobilien", "Deutschland", "re"), ("KGX.DE", "Kion", "Deutschland", "ind"),
    ("GBF.DE", "Bilfinger", "Deutschland", "ind"), ("AG1.DE", "Auto1", "Deutschland", "cyc"),
    ("DOU.DE", "Douglas", "Deutschland", "cyc"), ("HLAG.DE", "Hapag-Lloyd", "Deutschland", "ind"),
    ("DWNI.DE", "Deutsche Wohnen", "Deutschland", "re"), ("TUI1.DE", "TUI", "Deutschland", "cyc"),
    ("1COV.DE", "Covestro", "Deutschland", "mat"), ("HFG.DE", "HelloFresh", "Deutschland", "stap"),
]

EUROSTOXX = [
    ("ASML.AS", "ASML", "Niederlande", "tech"), ("MC.PA", "LVMH", "Frankreich", "cyc"),
    ("TTE.PA", "TotalEnergies", "Frankreich", "energy"), ("SAN.PA", "Sanofi", "Frankreich", "health"),
    ("OR.PA", "L'Oréal", "Frankreich", "stap"), ("SU.PA", "Schneider Electric", "Frankreich", "ind"),
    ("AI.PA", "Air Liquide", "Frankreich", "mat"), ("BNP.PA", "BNP Paribas", "Frankreich", "fin"),
    ("CS.PA", "AXA", "Frankreich", "fin"), ("RMS.PA", "Hermès", "Frankreich", "cyc"),
    ("EL.PA", "EssilorLuxottica", "Frankreich", "health"), ("SAF.PA", "Safran", "Frankreich", "ind"),
    ("DG.PA", "Vinci", "Frankreich", "ind"), ("BN.PA", "Danone", "Frankreich", "stap"),
    ("RI.PA", "Pernod Ricard", "Frankreich", "stap"), ("SGO.PA", "Saint-Gobain", "Frankreich", "ind"),
    ("KER.PA", "Kering", "Frankreich", "cyc"), ("IBE.MC", "Iberdrola", "Spanien", "util"),
    ("SAN.MC", "Banco Santander", "Spanien", "fin"), ("BBVA.MC", "BBVA", "Spanien", "fin"),
    ("ITX.MC", "Inditex", "Spanien", "cyc"), ("ENEL.MI", "Enel", "Italien", "util"),
    ("ENI.MI", "Eni", "Italien", "energy"), ("ISP.MI", "Intesa Sanpaolo", "Italien", "fin"),
    ("UCG.MI", "UniCredit", "Italien", "fin"), ("RACE.MI", "Ferrari", "Italien", "cyc"),
    ("STLAM.MI", "Stellantis", "Niederlande", "cyc"), ("NOKIA.HE", "Nokia", "Finnland", "tech"),
    ("NDA-FI.HE", "Nordea", "Finnland", "fin"), ("PRX.AS", "Prosus", "Niederlande", "comm"),
    ("ADYEN.AS", "Adyen", "Niederlande", "fin"), ("INGA.AS", "ING Groep", "Niederlande", "fin"),
    ("AD.AS", "Ahold Delhaize", "Niederlande", "stap"), ("WKL.AS", "Wolters Kluwer", "Niederlande", "ind"),
    ("ABI.BR", "AB InBev", "Belgien", "stap"),
]
EUROSTOXX_DE = ["SAP.DE", "SIE.DE", "ALV.DE", "DTE.DE", "MBG.DE", "BMW.DE", "BAS.DE", "BAYN.DE", "DB1.DE",
                "IFX.DE", "MUV2.DE", "ADS.DE", "DHL.DE", "RHM.DE", "ENR.DE", "AIR.DE", "VOW3.DE", "DBK.DE"]

US = [
    ("AAPL", "Apple", "tech", "ndx"), ("MSFT", "Microsoft", "tech", "ndx"), ("NVDA", "NVIDIA", "tech", "ndx"),
    ("AMZN", "Amazon", "cyc", "ndx"), ("GOOGL", "Alphabet A", "comm", "ndx"), ("META", "Meta Platforms", "comm", "ndx"),
    ("TSLA", "Tesla", "cyc", "ndx"), ("AVGO", "Broadcom", "tech", "ndx"), ("BRK-B", "Berkshire Hathaway B", "fin", "spx"),
    ("JPM", "JPMorgan Chase", "fin", "spx"), ("LLY", "Eli Lilly", "health", "spx"), ("V", "Visa", "fin", "spx"),
    ("UNH", "UnitedHealth", "health", "spx"), ("XOM", "Exxon Mobil", "energy", "spx"), ("MA", "Mastercard", "fin", "spx"),
    ("JNJ", "Johnson & Johnson", "health", "spx"), ("PG", "Procter & Gamble", "stap", "spx"), ("HD", "Home Depot", "cyc", "spx"),
    ("COST", "Costco", "stap", "ndx"), ("ABBV", "AbbVie", "health", "spx"), ("WMT", "Walmart", "stap", "ndx"),
    ("NFLX", "Netflix", "comm", "ndx"), ("BAC", "Bank of America", "fin", "spx"), ("CRM", "Salesforce", "tech", "spx"),
    ("ORCL", "Oracle", "tech", "spx"), ("CVX", "Chevron", "energy", "spx"), ("KO", "Coca-Cola", "stap", "spx"),
    ("MRK", "Merck & Co.", "health", "spx"), ("AMD", "AMD", "tech", "ndx"), ("PEP", "PepsiCo", "stap", "ndx"),
    ("ADBE", "Adobe", "tech", "ndx"), ("TMO", "Thermo Fisher", "health", "spx"), ("LIN", "Linde", "mat", "ndx"),
    ("ACN", "Accenture", "tech", "spx"), ("MCD", "McDonald's", "cyc", "spx"), ("CSCO", "Cisco", "tech", "ndx"),
    ("ABT", "Abbott", "health", "spx"), ("WFC", "Wells Fargo", "fin", "spx"), ("INTC", "Intel", "tech", "ndx"),
    ("DIS", "Walt Disney", "comm", "spx"), ("QCOM", "Qualcomm", "tech", "ndx"), ("TXN", "Texas Instruments", "tech", "ndx"),
    ("INTU", "Intuit", "tech", "ndx"), ("AMGN", "Amgen", "health", "ndx"), ("IBM", "IBM", "tech", "spx"),
    ("CAT", "Caterpillar", "ind", "spx"), ("GE", "GE Aerospace", "ind", "spx"), ("PM", "Philip Morris", "stap", "spx"),
    ("VZ", "Verizon", "comm", "spx"), ("NOW", "ServiceNow", "tech", "spx"), ("ISRG", "Intuitive Surgical", "health", "ndx"),
    ("AMAT", "Applied Materials", "tech", "ndx"), ("GS", "Goldman Sachs", "fin", "spx"), ("MS", "Morgan Stanley", "fin", "spx"),
    ("NEE", "NextEra Energy", "util", "spx"), ("SPGI", "S&P Global", "fin", "spx"), ("RTX", "RTX", "ind", "spx"),
    ("UBER", "Uber", "ind", "spx"), ("HON", "Honeywell", "ind", "ndx"), ("PFE", "Pfizer", "health", "spx"),
    ("LOW", "Lowe's", "cyc", "spx"), ("UNP", "Union Pacific", "ind", "spx"), ("T", "AT&T", "comm", "spx"),
    ("BKNG", "Booking Holdings", "cyc", "ndx"), ("BLK", "BlackRock", "fin", "spx"), ("SYK", "Stryker", "health", "spx"),
    ("PLD", "Prologis", "re", "spx"), ("MDT", "Medtronic", "health", "spx"), ("DE", "Deere", "ind", "spx"),
    ("LMT", "Lockheed Martin", "ind", "spx"), ("SCHW", "Charles Schwab", "fin", "spx"), ("C", "Citigroup", "fin", "spx"),
    ("ADP", "ADP", "ind", "ndx"), ("MU", "Micron", "tech", "ndx"), ("LRCX", "Lam Research", "tech", "ndx"),
    ("KLAC", "KLA", "tech", "ndx"), ("PANW", "Palo Alto Networks", "tech", "ndx"), ("SNPS", "Synopsys", "tech", "ndx"),
    ("CDNS", "Cadence Design", "tech", "ndx"), ("MELI", "MercadoLibre", "cyc", "ndx"), ("REGN", "Regeneron", "health", "ndx"),
    ("VRTX", "Vertex Pharma", "health", "ndx"), ("GILD", "Gilead", "health", "ndx"), ("SBUX", "Starbucks", "cyc", "ndx"),
    ("MDLZ", "Mondelez", "stap", "ndx"), ("ADI", "Analog Devices", "tech", "ndx"), ("PYPL", "PayPal", "fin", "ndx"),
    ("CRWD", "CrowdStrike", "tech", "ndx"), ("ABNB", "Airbnb", "cyc", "ndx"), ("MAR", "Marriott", "cyc", "ndx"),
    ("ORLY", "O'Reilly Automotive", "cyc", "ndx"), ("CTAS", "Cintas", "ind", "ndx"), ("CSX", "CSX", "ind", "ndx"),
    ("MNST", "Monster Beverage", "stap", "ndx"), ("PDD", "PDD Holdings", "cyc", "ndx"), ("FTNT", "Fortinet", "tech", "ndx"),
    ("WDAY", "Workday", "tech", "ndx"), ("NXPI", "NXP Semiconductors", "tech", "ndx"), ("MRVL", "Marvell", "tech", "ndx"),
    ("ADSK", "Autodesk", "tech", "ndx"), ("PCAR", "PACCAR", "ind", "ndx"), ("KDP", "Keurig Dr Pepper", "stap", "ndx"),
    ("AEP", "American Electric Power", "util", "ndx"), ("PAYX", "Paychex", "ind", "ndx"), ("ROST", "Ross Stores", "cyc", "ndx"),
    ("EXC", "Exelon", "util", "ndx"), ("FAST", "Fastenal", "ind", "ndx"), ("IDXX", "IDEXX", "health", "ndx"),
    ("EA", "Electronic Arts", "comm", "ndx"), ("XEL", "Xcel Energy", "util", "ndx"), ("CHTR", "Charter", "comm", "ndx"),
    ("DDOG", "Datadog", "tech", "ndx"), ("ZS", "Zscaler", "tech", "ndx"), ("TTD", "The Trade Desk", "tech", "ndx"),
    ("DXCM", "DexCom", "health", "ndx"), ("MCHP", "Microchip", "tech", "ndx"), ("LULU", "Lululemon", "cyc", "ndx"),
    ("ARM", "Arm Holdings", "tech", "ndx"), ("PLTR", "Palantir", "tech", "ndx"), ("APP", "AppLovin", "tech", "ndx"),
    ("AXON", "Axon", "ind", "ndx"), ("TMUS", "T-Mobile US", "comm", "ndx"), ("CMCSA", "Comcast", "comm", "ndx"),
    ("SHOP", "Shopify", "tech", "ndx"), ("DASH", "DoorDash", "cyc", "ndx"), ("CEG", "Constellation Energy", "util", "ndx"),
    ("MSTR", "Strategy", "tech", "ndx"), ("COIN", "Coinbase", "fin", "spx"), ("ANET", "Arista Networks", "tech", "spx"),
    ("KKR", "KKR", "fin", "spx"), ("BX", "Blackstone", "fin", "spx"), ("COP", "ConocoPhillips", "energy", "spx"),
    ("SO", "Southern Company", "util", "spx"), ("DUK", "Duke Energy", "util", "spx"), ("MMM", "3M", "ind", "spx"),
    ("NKE", "Nike", "cyc", "spx"), ("BA", "Boeing", "ind", "spx"), ("F", "Ford", "cyc", "spx"), ("GM", "General Motors", "cyc", "spx"),
    ("TGT", "Target", "stap", "spx"), ("CVS", "CVS Health", "health", "spx"), ("BMY", "Bristol-Myers Squibb", "health", "spx"),
    ("O", "Realty Income", "re", "spx"), ("AMT", "American Tower", "re", "spx"), ("CL", "Colgate-Palmolive", "stap", "spx"),
    ("MO", "Altria", "stap", "spx"), ("UPS", "UPS", "ind", "spx"), ("GD", "General Dynamics", "ind", "spx"),
]

ETFS = [
    ("SPY", "SPDR S&P 500 ETF", "USA", "Aktien USA"), ("QQQ", "Invesco QQQ (NASDAQ 100)", "USA", "Aktien USA"),
    ("IWM", "iShares Russell 2000", "USA", "Aktien USA Nebenwerte"), ("DIA", "SPDR Dow Jones", "USA", "Aktien USA"),
    ("VTI", "Vanguard Total Stock Market", "USA", "Aktien USA"), ("EEM", "iShares MSCI Emerging Markets", "USA", "Schwellenländer"),
    ("TLT", "iShares 20+ Year Treasury", "USA", "Staatsanleihen lang"), ("IEF", "iShares 7-10 Year Treasury", "USA", "Staatsanleihen mittel"),
    ("SHY", "iShares 1-3 Year Treasury", "USA", "Staatsanleihen kurz"), ("LQD", "iShares Investment Grade Corp.", "USA", "Unternehmensanleihen"),
    ("HYG", "iShares High Yield Corp.", "USA", "Hochzinsanleihen"), ("GLD", "SPDR Gold Shares", "USA", "Gold"),
    ("SLV", "iShares Silver Trust", "USA", "Silber"), ("SMH", "VanEck Semiconductor", "USA", "Halbleiter"),
    ("XLK", "Technology Select Sector", "USA", "Sektor Technologie"), ("XLF", "Financial Select Sector", "USA", "Sektor Finanzen"),
    ("XLE", "Energy Select Sector", "USA", "Sektor Energie"), ("XLV", "Health Care Select Sector", "USA", "Sektor Gesundheit"),
    ("XLI", "Industrial Select Sector", "USA", "Sektor Industrie"), ("XLY", "Consumer Discretionary Select", "USA", "Sektor Zyklischer Konsum"),
    ("XLP", "Consumer Staples Select", "USA", "Sektor Basiskonsum"), ("XLU", "Utilities Select Sector", "USA", "Sektor Versorger"),
    ("XLB", "Materials Select Sector", "USA", "Sektor Grundstoffe"), ("XLRE", "Real Estate Select Sector", "USA", "Sektor Immobilien"),
    ("XLC", "Communication Services Select", "USA", "Sektor Kommunikation"), ("ARKK", "ARK Innovation", "USA", "Thematisch"),
    ("EUNL.DE", "iShares Core MSCI World", "Irland", "Aktien Welt"), ("VWRL.AS", "Vanguard FTSE All-World", "Irland", "Aktien Welt"),
    ("EXS1.DE", "iShares Core DAX", "Deutschland", "Aktien Deutschland"), ("SXR8.DE", "iShares Core S&P 500", "Irland", "Aktien USA"),
    ("EQQQ.DE", "Invesco EQQQ NASDAQ-100", "Irland", "Aktien USA"), ("IS3N.DE", "iShares Core MSCI EM IMI", "Irland", "Schwellenländer"),
    ("XDWD.DE", "Xtrackers MSCI World", "Irland", "Aktien Welt"), ("EXSA.DE", "iShares STOXX Europe 600", "Deutschland", "Aktien Europa"),
    ("4GLD.DE", "Xetra-Gold", "Deutschland", "Gold"),
]

SECTOR_ETFS = {"Technologie": "XLK", "Finanzen": "XLF", "Energie": "XLE", "Gesundheit": "XLV", "Industrie": "XLI",
               "Zyklischer Konsum": "XLY", "Basiskonsum": "XLP", "Versorger": "XLU", "Grundstoffe": "XLB",
               "Immobilien": "XLRE", "Kommunikation": "XLC"}

# (Symbol, Name, Land/Region, Börse-Kürzel, Rolle)
INDICES = [
    ("^GDAXI", "DAX", "Deutschland", "XETRA", "DAX"), ("^MDAXI", "MDAX", "Deutschland", "XETRA", "MDAX"),
    ("^SDAXI", "SDAX", "Deutschland", "XETRA", None), ("^TECDAX", "TecDAX", "Deutschland", "XETRA", None),
    ("^GSPC", "S&P 500", "USA", "NYSE", "S&P 500"), ("^NDX", "NASDAQ 100", "USA", "NASDAQ", "NASDAQ 100"),
    ("^IXIC", "Nasdaq Composite", "USA", "NASDAQ", None), ("^DJI", "Dow Jones", "USA", "NYSE", "Dow Jones"),
    ("^RUT", "Russell 2000", "USA", "NYSE", None), ("^990100-USD-STRD", "MSCI World", "Welt", "NYSE", "MSCI World"),
    ("^STOXX50E", "EURO STOXX 50", "Eurozone", "EURONEXT", "EURO STOXX 50"), ("^STOXX", "STOXX Europe 600", "Europa", "EURONEXT", None),
    ("^FTSE", "FTSE 100", "Großbritannien", "LSE", "FTSE 100"), ("^FCHI", "CAC 40", "Frankreich", "EURONEXT", None),
    ("^N225", "Nikkei 225", "Japan", "TSE", "Nikkei 225"), ("^HSI", "Hang Seng", "Hongkong", "HKEX", "Hang Seng"),
    ("000001.SS", "Shanghai Composite", "China", "SSE", None), ("^BSESN", "BSE Sensex", "Indien", "BSE", None),
]
VOLATILITY = [("^VIX", "VIX (S&P 500 Volatilität)", "USA", "NYSE"), ("^VXN", "VXN (Nasdaq-100 Volatilität)", "USA", "NASDAQ")]
BONDS = [  # Renditen in Prozent (CBOE-Zinsindizes)
    ("^IRX", "US-Staatsanleihen 13 Wochen", "USA"), ("^FVX", "US-Staatsanleihen 5 Jahre", "USA"),
    ("^TNX", "US-Staatsanleihen 10 Jahre", "USA"), ("^TYX", "US-Staatsanleihen 30 Jahre", "USA"),
]
FX = [
    ("EURUSD=X", "EUR/USD"), ("EURGBP=X", "EUR/GBP"), ("EURJPY=X", "EUR/JPY"), ("EURCHF=X", "EUR/CHF"),
    ("GBPUSD=X", "GBP/USD"), ("USDJPY=X", "USD/JPY"), ("USDCHF=X", "USD/CHF"), ("USDCNY=X", "USD/CNY"),
    ("AUDUSD=X", "AUD/USD"), ("DX-Y.NYB", "US-Dollar-Index"),
]
COMMODITIES = [
    ("GC=F", "Gold", "Edelmetalle"), ("SI=F", "Silber", "Edelmetalle"), ("PL=F", "Platin", "Edelmetalle"),
    ("HG=F", "Kupfer", "Industriemetalle"), ("CL=F", "Rohöl WTI", "Energie"), ("BZ=F", "Rohöl Brent", "Energie"),
    ("NG=F", "Erdgas (Henry Hub)", "Energie"), ("ZW=F", "Weizen", "Agrar"), ("ZC=F", "Mais", "Agrar"),
    ("KC=F", "Kaffee", "Agrar"), ("CC=F", "Kakao", "Agrar"),
]

EXCHANGE_BY_SUFFIX = {
    ".DE": ("XETRA", "EUR", "Europa"), ".PA": ("EURONEXT", "EUR", "Europa"), ".AS": ("EURONEXT", "EUR", "Europa"),
    ".BR": ("EURONEXT", "EUR", "Europa"), ".MI": ("BIT", "EUR", "Europa"), ".MC": ("BME", "EUR", "Europa"),
    ".HE": ("NASDAQHEL", "EUR", "Europa"), ".L": ("LSE", "GBP", "Europa"), ".SW": ("SIX", "CHF", "Europa"),
}

HEADLINE_INDICES = ["^GDAXI", "^MDAXI", "^GSPC", "^NDX", "^DJI", "^990100-USD-STRD", "^STOXX50E", "^FTSE", "^N225", "^HSI"]


def _stock_exchange(symbol: str) -> tuple[str, str, str]:
    for suf, val in EXCHANGE_BY_SUFFIX.items():
        if symbol.endswith(suf):
            return val
    return ("NYSE/NASDAQ", "USD", "Nordamerika")


def build_universe() -> list[dict]:
    """Liefert alle Stamm-Instrumente als Dictionaries."""
    out: dict[str, dict] = {}

    def add(sym, **kw):
        cur = out.get(sym)
        if cur:
            cur["memberships"] = sorted(set(cur["memberships"]) | set(kw.get("memberships", [])))
            return
        kw.setdefault("memberships", [])
        kw.setdefault("provider_ids", {"yahoo": sym})
        out[sym] = {"symbol": sym, **kw}

    for lst, idx in ((DAX, "DAX"), (MDAX, "MDAX"), (EUROSTOXX, "EURO STOXX 50")):
        for sym, name, country, sec in lst:
            ex, cur, region = _stock_exchange(sym)
            add(sym, name=name, kind="stock", exchange=ex, currency=cur, country=country, region=region,
                sector=SECTORS[sec], memberships=[idx])
    for sym in EUROSTOXX_DE:
        if sym in out:
            out[sym]["memberships"] = sorted(set(out[sym]["memberships"]) | {"EURO STOXX 50"})
    for sym, name, sec, idx in US:
        mem = ["S&P 500"] + (["NASDAQ 100"] if idx == "ndx" else [])
        if sym in ("PDD", "ARM", "MELI", "SHOP"):
            mem = ["NASDAQ 100"]  # keine S&P-500-Mitglieder
        country = {"PDD": "China", "ARM": "Großbritannien", "MELI": "Argentinien", "SHOP": "Kanada"}.get(sym, "USA")
        add(sym, name=name, kind="stock", exchange="NYSE/NASDAQ", currency="USD", country=country,
            region="Nordamerika", sector=SECTORS[sec], memberships=mem)
    for sym, name, country, cat in ETFS:
        ex, cur, region = _stock_exchange(sym)
        add(sym, name=name, kind="etf", exchange=ex, currency=cur, country=country, region=region,
            sector=None, meta={"category": cat})
    for sym, name, country, ex, _role in INDICES:
        add(sym, name=name, kind="index", exchange=ex, currency=None, country=country,
            region=None, meta={"headline": sym in HEADLINE_INDICES})
    for sym, name, country, ex in VOLATILITY:
        add(sym, name=name, kind="volatility", exchange=ex, currency=None, country=country)
    for sym, name, country in BONDS:
        add(sym, name=name, kind="bond", exchange="CBOE", currency="%", country=country, meta={"unit": "Rendite %"})
    for sym, name in FX:
        add(sym, name=name, kind="fx", exchange="FX", currency=None, country=None)
    for sym, name, cat in COMMODITIES:
        add(sym, name=name, kind="commodity", exchange="CME/ICE", currency="USD", country=None, meta={"category": cat})
    return list(out.values())


# --------------------------------------------------------------------------- Handelszeiten
@dataclass(frozen=True)
class Session:
    code: str
    name: str
    tz: str
    open: time
    close: time
    lunch: tuple[time, time] | None = None
    reference: str | None = None  # Index zur Plausibilisierung (Feiertage)


EXCHANGES = [
    Session("XETRA", "Xetra Frankfurt", "Europe/Berlin", time(9, 0), time(17, 30), None, "^GDAXI"),
    Session("EURONEXT", "Euronext Paris/Amsterdam", "Europe/Paris", time(9, 0), time(17, 30), None, "^FCHI"),
    Session("LSE", "London Stock Exchange", "Europe/London", time(8, 0), time(16, 30), None, "^FTSE"),
    Session("NYSE", "NYSE / NASDAQ", "America/New_York", time(9, 30), time(16, 0), None, "^GSPC"),
    Session("TSE", "Tokio", "Asia/Tokyo", time(9, 0), time(15, 30), (time(11, 30), time(12, 30)), "^N225"),
    Session("HKEX", "Hongkong", "Asia/Hong_Kong", time(9, 30), time(16, 0), (time(12, 0), time(13, 0)), "^HSI"),
    Session("SSE", "Shanghai", "Asia/Shanghai", time(9, 30), time(15, 0), (time(11, 30), time(13, 0)), "000001.SS"),
    Session("BSE", "Mumbai", "Asia/Kolkata", time(9, 15), time(15, 30), None, "^BSESN"),
]
EXCHANGE_FOR_SYMBOL_SUFFIX = {".DE": "XETRA", ".PA": "EURONEXT", ".AS": "EURONEXT", ".BR": "EURONEXT",
                              ".MI": "EURONEXT", ".MC": "EURONEXT", ".HE": "EURONEXT", ".L": "LSE"}


def session_state(sess: Session, now_utc: datetime | None = None) -> dict:
    """Regulärer Handelsstatus nach Uhrzeit (Feiertage werden über die Kursaktualität geprüft)."""
    now_utc = now_utc or datetime.utcnow()
    tz = ZoneInfo(sess.tz)
    local = now_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(tz)
    open_dt = local.replace(hour=sess.open.hour, minute=sess.open.minute, second=0, microsecond=0)
    close_dt = local.replace(hour=sess.close.hour, minute=sess.close.minute, second=0, microsecond=0)
    weekday = local.weekday() < 5
    state = "geschlossen"
    if weekday and open_dt <= local < close_dt:
        state = "offen"
        if sess.lunch:
            l0 = local.replace(hour=sess.lunch[0].hour, minute=sess.lunch[0].minute, second=0, microsecond=0)
            l1 = local.replace(hour=sess.lunch[1].hour, minute=sess.lunch[1].minute, second=0, microsecond=0)
            if l0 <= local < l1:
                state = "mittagspause"
    # nächstes Ereignis
    if state == "offen":
        nxt, label = close_dt, "schließt"
    else:
        cand = open_dt if (weekday and local < open_dt) else open_dt + timedelta(days=1)
        while cand.weekday() >= 5:
            cand += timedelta(days=1)
        nxt, label = cand, "öffnet"
    return {
        "code": sess.code,
        "name": sess.name,
        "state": state,
        "local_time": local.strftime("%H:%M"),
        "tz": sess.tz,
        "next_event": label,
        "next_event_at": nxt.astimezone(ZoneInfo("UTC")).replace(tzinfo=None),
        "hours": f"{sess.open.strftime('%H:%M')}–{sess.close.strftime('%H:%M')} ({sess.tz.split('/')[-1].replace('_', ' ')})",
        "reference": sess.reference,
    }


def exchange_for_symbol(symbol: str, kind: str | None = None) -> str | None:
    if kind in ("crypto",):
        return None
    if kind in ("fx", "commodity", "bond"):
        return None
    for suf, code in EXCHANGE_FOR_SYMBOL_SUFFIX.items():
        if symbol.endswith(suf):
            return code
    for sym, _n, _c, ex, _r in INDICES:
        if sym == symbol:
            return ex if ex in {s.code for s in EXCHANGES} else ("NYSE" if ex == "NASDAQ" else ex)
    return "NYSE"


def any_market_open(now_utc: datetime | None = None, codes: tuple[str, ...] = ("XETRA", "NYSE", "LSE", "EURONEXT")) -> bool:
    return any(session_state(s, now_utc)["state"] == "offen" for s in EXCHANGES if s.code in codes)
