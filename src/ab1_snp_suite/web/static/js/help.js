(function () {
  "use strict";

  var activeTab = "quickstart";
  var searchQuery = "";

  function _lang() {
    if (typeof window !== "undefined" && window.AB1_I18N && typeof window.AB1_I18N.getLang === "function") {
      var code = window.AB1_I18N.getLang();
      if (code === "tr" || code === "de" || code === "fr" || code === "en") return code;
    }
    return "en";
  }

  function _esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var HELP_SECTIONS = {
    tr: [
      {
        id: "quickstart",
        icon: "&#128640;",
        title: "H\u0131zl\u0131 Ba\u015flang\u0131\u00e7",
        subtitle: "S\u0131f\u0131rdan yay\u0131na haz\u0131r SNP analizine 5 ad\u0131m",
        cards: [
          {
            title: "AB1 SNP Suite Nedir?",
            tags: "genel giri\u015f \u00f6zet ab1 sanger",
            body: "<p><strong>AB1 SNP Suite</strong>, Sanger dizileme (<code>.ab1</code> / ABIF) kromatogramlar\u0131n\u0131 referans FASTA dizisine hizalayan; homozigot SNP, heterozigot \u00e7ift pik (IUPAC) ve indel varyantlar\u0131n\u0131 otomatik tespit eden; <strong>%100 yerel ve \u00e7evrimd\u0131\u015f\u0131</strong> \u00e7al\u0131\u015fan bir biyoinformatik uygulamas\u0131d\u0131r.</p>"
              + "<div class=\"help-callout help-callout-info\"><strong>Gizlilik Garantisi:</strong> Dizileme dosyalar\u0131n\u0131z hi\u00e7bir sunucuya y\u00fcklenmez. T\u00fcm analizler kendi bilgisayar\u0131n\u0131zda ger\u00e7ekle\u015fir.</div>"
          },
          {
            title: "Ad\u0131m Ad\u0131m Temel \u0130\u015f Ak\u0131\u015f\u0131",
            tags: "ad\u0131m ba\u015flang\u0131\u00e7 y\u00fckle analiz fasta",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>\u00c7al\u0131\u015fma Olu\u015fturun:</strong> Ana Sayfa'dan <code>+ Yeni \u00c7al\u0131\u015fma Ba\u015flat</code> d\u00fc\u011fmesine bas\u0131n (veya denemek i\u00e7in <code>Demo \u00c7al\u0131\u015fma Olu\u015ftur</code>). Bir referans <code>.fasta</code> dosyas\u0131 ve diledi\u011finiz kadar <code>.ab1</code> dosyas\u0131 se\u00e7in.</li>"
              + "<li><strong>Kalite Kontrol (QC) Tablosuna Bak\u0131n:</strong> \u00d6rneklerin hangi y\u00f6nde hizaland\u0131\u011f\u0131n\u0131 (<code>+ FWD</code> / <code>- RC</code>), ortalama Phred kalitesini ve hizalama kapsama aral\u0131\u011f\u0131n\u0131 kontrol edin.</li>"
              + "<li><strong>B\u00f6lgeleri (Exon / Intron / CDS) Tan\u0131mlay\u0131n:</strong> \u0130sterseniz Exon/CDS aral\u0131\u011f\u0131 ve okuma \u00e7er\u00e7evesi (<code>+1/+2/+3</code>) ekleyerek <strong>canl\u0131 amino asit \u00e7evirisini</strong> a\u00e7\u0131n.</li>"
              + "<li><strong>Kromatogramlar\u0131 Do\u011frulay\u0131n:</strong> SNP Matrisi'nden bir pozisyona t\u0131klay\u0131n veya <strong>H\u0131zl\u0131 Tarama (Swipe)</strong> sekmesiyle aday SNP'leri h\u0131zl\u0131ca eleyip <strong>Teyit Listesi</strong>'ne al\u0131n.</li>"
              + "<li><strong>Kaydedin ve D\u0131\u015fa Aktar\u0131n:</strong> <code>Cmd/Ctrl+S</code> ile \u00e7al\u0131\u015fman\u0131z\u0131 kaydedin; 6+ sayfal\u0131 Excel (<code>.xlsx</code>), Diploid/IUPAC CSV, yay\u0131n kalitesinde <strong>SVG/PNG</strong> pik grafi\u011fi veya tek dosya <strong>\u00e7evrimd\u0131\u015f\u0131 HTML</strong> raporu indirin.</li>"
              + "</ol>"
          },
          {
            title: "3 Ana G\u00f6r\u00fcn\u00fcm Sekmesi",
            tags: "sekme \u00e7al\u0131\u015fma alan\u0131 triage teyit workspace",
            body: "<ul class=\"help-list\">"
              + "<li><strong>&#128202; \u00c7al\u0131\u015fma Alan\u0131 (Workspace):</strong> T\u00fcm analiz ara\u00e7lar\u0131: QC tablosu, Exon/CDS y\u00f6neticisi, Focus aral\u0131\u011f\u0131, SNP Matrisi, etkile\u015fimli kromatogram kar\u015f\u0131la\u015ft\u0131r\u0131c\u0131, Amino Asit paneli ve Flag paneli.</li>"
              + "<li><strong>&#127183; H\u0131zl\u0131 Tarama (Quick Swipe Triage):</strong> Aktif filtrelerinizdeki aday SNP'leri kart kart g\u00f6sterir; sa\u011fa kayd\u0131rarak Teyit Listesi'ne al\u0131r, sola kayd\u0131rarak artefakt diye elersiniz.</li>"
              + "<li><strong>&#9989; Teyit Listesi (Confirmed List):</strong> Sa\u011fa kayd\u0131rd\u0131\u011f\u0131n\u0131z ger\u00e7ek SNP'leri son kez inceler, not ekler ve <strong>yaln\u0131zca onayl\u0131 ger\u00e7ek SNP'lerden</strong> olu\u015fan temiz Excel/CSV d\u0131\u015fa aktar\u0131rs\u0131n\u0131z.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "chromatogram",
        icon: "&#128200;",
        title: "Kromatogram & G\u00f6r\u00fcnt\u00fcleyici",
        subtitle: "Etkile\u015fimli pik inceleme, koordinat modlar\u0131 ve se\u00e7im ara\u00e7lar\u0131",
        cards: [
          {
            title: "Temel Kromatogram Kontrolleri",
            tags: "zoom gain y-gain x-zoom stacked overlay rc view auto-scale phred",
            body: "<ul class=\"help-list\">"
              + "<li><strong>X-Zoom (0.15x \u2013 4.0x):</strong> Pencere geni\u015fli\u011fi %100 sabit kal\u0131rken yatay yak\u0131nla\u015ft\u0131rma yapar. K\u00fc\u00e7\u00fcltt\u00fck\u00e7e tek ekranda 200+ baz\u0131 ayn\u0131 anda g\u00f6rebilirsiniz.</li>"
              + "<li><strong>Y-Gain &amp; Auto-Scale Y:</strong> Pik y\u00fcksekli\u011fini art\u0131r\u0131r/azalt\u0131r. <code>Auto-Scale Y</code> a\u00e7\u0131kken her \u00f6rne\u011fin g\u00f6r\u00fcnen penceredeki pik y\u00fcksekli\u011fi otomatik dengelenir (zay\u0131f sinyalli \u00f6rnekleri g\u00f6rmek i\u00e7in idealdir).</li>"
              + "<li><strong>Alt Alta (Stacked) vs \u00dcst \u00dcste (Overlay):</strong> <code>Stacked</code> her \u00f6rne\u011fi ayr\u0131 izde g\u00f6sterir. <code>Overlay</code> se\u00e7ili \u00f6rneklerin sinyallerini tek eksende \u00fcst \u00fcste bindirir.</li>"
              + "<li><strong>RC G\u00f6r\u00fcn\u00fcm (3'&rarr;5'):</strong> T\u00fcm kromatogram\u0131, referans\u0131 ve baz etiketlerini anl\u0131k olarak ters tamamlay\u0131c\u0131 (reverse-complement) y\u00f6nde g\u00f6sterir.</li>"
              + "<li><strong>\u0130z Filtreleri (Temsili / Sadece Varyant / T\u00fcm\u00fc):</strong> \u00c7ok say\u0131da \u00f6rne\u011finiz varsa yaln\u0131zca her genotipten temsili \u00f6rnekleri veya sadece o pozisyonda varyant ta\u015f\u0131yan \u00f6rnekleri g\u00f6stererek ekran\u0131 sadele\u015ftirir.</li>"
              + "<li><strong>Genel Bak\u0131\u015f Minimap:</strong> Referans\u0131n tamam\u0131n\u0131, Exon/Intron bantlar\u0131n\u0131, SNP ve Flag i\u015faretlerini g\u00f6sterir; t\u0131klayarak veya s\u00fcr\u00fckleyerek an\u0131nda istenen pozisyona z\u0131playabilirsiniz.</li>"
              + "</ul>"
          },
          {
            title: "3 Koordinat / Baz Numaraland\u0131rma Modu",
            tags: "koordinat baz s\u0131ras\u0131 ref pos own ab1 region pos",
            body: "<ul class=\"help-list\">"
              + "<li><strong>1. Referans S\u0131ras\u0131 (Ref Pos):</strong> T\u00fcm \u00f6rnekler referans FASTA dizisinin 1-tabanl\u0131 konumuna g\u00f6re numaraland\u0131r\u0131l\u0131r (varsay\u0131lan).</li>"
              + "<li><strong>2. Numunenin Kendi S\u0131ras\u0131 (Own AB1 Pos):</strong> Her \u00f6rnek kendi ham <code>.ab1</code> dosyas\u0131ndaki orijinal 1-tabanl\u0131 baz s\u0131ras\u0131n\u0131 g\u00f6sterir (FinchTV / SnapGene ile birebir kar\u015f\u0131la\u015ft\u0131rma i\u00e7in).</li>"
              + "<li><strong>3. B\u00f6lge / Exon-Intron S\u0131ras\u0131 (Region Pos):</strong> Tan\u0131mlad\u0131\u011f\u0131n\u0131z aktif Exon/CDS/Intron b\u00f6lgesi i\u00e7indeki g\u00f6receli baz numaras\u0131n\u0131 (ve varsa \u00f6zel <code>Ba\u015flang\u0131\u00e7 No</code> de\u011ferini) g\u00f6sterir.</li>"
              + "</ul>"
          },
          {
            title: "S\u00fcr\u00fckle-Se\u00e7, Motif Arama, Peak Inspector & PNG/SVG",
            tags: "se\u00e7 kopyala fasta motif iupac peak inspector png svg",
            body: "<ul class=\"help-list\">"
              + "<li><strong>S\u00fcr\u00fckle-Se\u00e7:</strong> Herhangi bir \u00f6rnek veya referans ba\u015fl\u0131\u011f\u0131 \u00fczerinde fareyle s\u00fcr\u00fckleyip aral\u0131k se\u00e7in; uzunluk, GC% ve yerel AB1 aral\u0131\u011f\u0131n\u0131 g\u00f6r\u00fcn. <code>Dizi Kopyala</code>, <code>RC Kopyala</code>, <code>FASTA / Multi-FASTA</code>, <code>Se\u00e7imi Focusla</code> veya <code>Se\u00e7imi Flagle</code> butonlar\u0131n\u0131 kullan\u0131n.</li>"
              + "<li><strong>Motif Arama:</strong> Referans \u00fczerinde primer veya restriksiyon motifi arar (IUPAC kodlar\u0131 ve ters tamamlay\u0131c\u0131 e\u015fle\u015fme desteklenir).</li>"
              + "<li><strong>Peak Inspector:</strong> Kromatogramda herhangi bir baza t\u0131klad\u0131\u011f\u0131n\u0131zda A/C/G/T pik \u015fiddetlerini, ikincil pik oran\u0131n\u0131, Phred skorunu ve varsa kodon/AA etkisini ayr\u0131nt\u0131l\u0131 g\u00f6sterir.</li>"
              + "<li><strong>PNG / SVG D\u0131\u015fa Aktar\u0131m:</strong> Makale ve posterler i\u00e7in y\u00fcksek \u00e7\u00f6z\u00fcn\u00fcrl\u00fckl\u00fc PNG veya vekt\u00f6rel SVG kromatogram fig\u00fcr\u00fc kaydeder.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "variants",
        icon: "&#129516;",
        title: "Varyant \u00c7a\u011f\u0131rma & F/R",
        subtitle: "Phred, ikincil pik oran\u0131, F/R \u00e7ift iplik uyumu ve HWE/Segregasyon",
        cards: [
          {
            title: "Temel E\u015fik Parametreleri (Canl\u0131 G\u00fcncellenir)",
            tags: "phred secondary ratio mott trim het heterozigot kalite",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Min Phred (varsay\u0131lan 20):</strong> Q20 = %99 baz do\u011frulu\u011fu, Q30 = %99.9 do\u011fruluk. Bu e\u015fi\u011fin alt\u0131ndaki bazlar <code>LOW_QUAL (N)</code> olarak i\u015faretlenir ve yanl\u0131\u015f pozitif SNP \u00e7a\u011fr\u0131s\u0131 engellenir.</li>"
              + "<li><strong>Min \u0130kincil Pik Oran\u0131 (varsay\u0131lan 0.25):</strong> Bir pozisyonda ikinci en y\u00fcksek pik, birincil pikin en az %25'i kadarsa (ve yerel maksimum ko\u015fulunu sa\u011fl\u0131yorsa) <strong>Heterozigot (IUPAC)</strong> \u00e7a\u011fr\u0131s\u0131 yap\u0131l\u0131r. \u00d6rn. A+G &rarr; <code>R</code>.</li>"
              + "<li><strong>Mott U\u00e7 K\u0131rpma (varsay\u0131lan 0.05):</strong> Sanger okumalar\u0131n\u0131n ba\u015f ve sonundaki d\u00fc\u015f\u00fck kaliteli g\u00fcr\u00fclt\u00fcl\u00fc u\u00e7lar\u0131 hizalama \u00f6ncesinde otomatik keser.</li>"
              + "</ul>"
          },
          {
            title: "Forward + Reverse (F/R) \u00c7ift \u0130plik E\u015fle\u015ftirme",
            tags: "f/r forward reverse concordance \u00e7ift iplik uyum",
            body: "<p>Ayn\u0131 \u00f6rne\u011fin ileri ve geri primer okumalar\u0131 (<code>Sample01_F</code> / <code>Sample01_R</code>, <code>-FWD</code>/<code>-REV</code>, <code>_Forward</code>/<code>_Reverse</code>, <code>_1F</code>/<code>_1R</code>) otomatik e\u015fle\u015ftirilir. Ters okumalar reverse-complement edilerek pik-pik hizalan\u0131r.</p>"
              + "<ul class=\"help-list\">"
              + "<li><span class=\"fr-pill fr-concordant\">&#10003; F/R</span> <strong>Uyumlu (CONCORDANT):</strong> Hem ileri hem geri okuma ayn\u0131 genotipi do\u011fruluyor &mdash; en y\u00fcksek g\u00fcven d\u00fczeyi.</li>"
              + "<li><span class=\"fr-pill fr-discordant\">&#9888; F/R</span> <strong>Uyumsuz (DISCORDANT):</strong> \u0130ki zincir farkl\u0131 baz veriyor &mdash; kromatogramdan manuel kontrol gerekir (boya artefakt\u0131 veya tek zincir g\u00fcr\u00fclt\u00fcs\u00fc olabilir).</li>"
              + "<li><span class=\"fr-pill fr-single\">1x</span> <strong>Tek Zincir:</strong> O pozisyonda yaln\u0131zca bir okuma kapsam\u0131 var.</li>"
              + "</ul>"
          },
          {
            title: "Segregasyon, HWE ve Homopolimer Rozetleri",
            tags: "segregasyon hwe all_3_genotypes hom_alt het_only suspect_het_excess indel homopolymer poly",
            body: "<ul class=\"help-list\">"
              + "<li><strong>ALL_3_GENOTYPES:</strong> Pop\u00fclasyonda her 3 genotip de (Ref/Ref, Ref/Alt, Alt/Alt) mevcut &mdash; klasik Mendel da\u011f\u0131l\u0131m\u0131.</li>"
              + "<li><strong>HOM_ALT_CONFIRMED:</strong> En az bir \u00f6rnekte net homozigot alternatif alel (Alt/Alt) var.</li>"
              + "<li><strong>FIXED_ALT:</strong> Kapsanan t\u00fcm \u00f6rnekler referanstan farkl\u0131 olarak ayn\u0131 alternatif aleli ta\u015f\u0131yor (referans/su\u015f fark\u0131).</li>"
              + "<li><strong>HET_ONLY:</strong> Yaln\u0131zca heterozigot g\u00f6r\u00fcl\u00fcyor (nadiren d\u00fc\u015f\u00fck MAF SNP, bazen paralog/ko-amplifikasyon i\u015fareti).</li>"
              + "<li><strong>SUSPECT_HET_EXCESS (HWE):</strong> Hardy-Weinberg dengesine g\u00f6re a\u015f\u0131r\u0131 heterozigot fazlas\u0131 var &mdash; ps\u00f6dogen veya primer spesifikli\u011fi kontrol edilmelidir.</li>"
              + "<li><strong>Poly-G&times;8 / Homopolimer &amp; Anlaml\u0131 Indel:</strong> Uzun tek-baz tekrarlar\u0131nda (homopolimer) kayma uyar\u0131s\u0131 verir; <code>Anlaml\u0131 Indel</code> filtresi en az 2 \u00f6rnekte ve &ge;%5 s\u0131kl\u0131kta g\u00f6r\u00fclen indelleri ay\u0131r\u0131r.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "coding",
        icon: "&#129514;",
        title: "Exon/CDS & Amino Asit",
        subtitle: "Okuma \u00e7er\u00e7evesi (+1/+2/+3), zincir (+/-), kodon \u00e7evirisi ve Focus",
        cards: [
          {
            title: "Mevcut \u00c7al\u0131\u015fman\u0131zda Amino Asit \u00c7evirisi Nas\u0131l Yap\u0131l\u0131r?",
            tags: "exon cds amino asit kodon \u00e7eviri nas\u0131l frame \u00e7er\u00e7eve zincir",
            body: "<ol class=\"help-steps\">"
              + "<li>\u00dcstteki <strong>B\u00f6lgeler (Exon / Intron / CDS)</strong> \u00e7ubu\u011funda ad\u0131 (<code>Exon 1</code>) yaz\u0131n ve t\u00fcr olarak <strong><code>Exon</code></strong> veya <strong><code>CDS</code></strong> se\u00e7in.</li>"
              + "<li>Referanstaki <strong>Ba\u015flang\u0131\u00e7</strong> ve <strong>Biti\u015f</strong> baz konumlar\u0131n\u0131 girin (veya kromatogramda s\u00fcr\u00fckleyip <code>Se\u00e7imden Al</code>'a bas\u0131n).</li>"
              + "<li><strong>\u00c7er\u00e7eve (<code>+1</code>, <code>+2</code>, <code>+3</code>)</strong> ve <strong>Zincir (<code>+</code>, <code>-</code>)</strong> se\u00e7imini yap\u0131p <code>+ B\u00f6lge Ekle</code>'ye bas\u0131n.</li>"
              + "<li>SNP Matrisi'ndeki <strong>Kodon / AA</strong> s\u00fctunu, Peak Inspector ve H\u0131zl\u0131 Tarama kartlar\u0131 <strong>an\u0131nda g\u00fcncellenir</strong> (yeniden analiz gerekmez).</li>"
              + "</ol>"
          },
          {
            title: "Okuma \u00c7er\u00e7evesi (+1 / +2 / +3) ve Zincir (+ / -) Mant\u0131\u011f\u0131",
            tags: "frame \u00e7er\u00e7eve +1 +2 +3 strand zincir atg kodon faz",
            body: "<p>Standart Genetik Kod (NCBI Table 1) kullan\u0131l\u0131r. B\u00f6lgenizin dizisi <code>ATGGCCTAG...</code> olsun:</p>"
              + "<div class=\"help-code-box\">"
              + "<div><strong>Frame +1:</strong> <code>ATG</code> | <code>GCC</code> | <code>TAG</code> &rarr; Met - Ala - * (1. bazdan ba\u015flar)</div>"
              + "<div><strong>Frame +2:</strong> A | <code>TGG</code> | <code>CCT</code> | AG &rarr; Trp - Pro (1 baz atlar &mdash; \u00f6nceki ekzondan faz 1 sarkma)</div>"
              + "<div><strong>Frame +3:</strong> AT | <code>GGC</code> | <code>CTA</code> | G &rarr; Gly - Leu (2 baz atlar &mdash; \u00f6nceki ekzondan faz 2 sarkma)</div>"
              + "</div>"
              + "<p style=\"margin-top:8px;\"><strong>Zincir (Strand):</strong> Gen referans FASTA dizinizde 5'&rarr;3' y\u00f6nde kodlan\u0131yorsa <code>+</code>; ters y\u00f6nde (komplementer iplikte) kodlan\u0131yorsa <code>-</code> se\u00e7in. <code>-</code> se\u00e7ildi\u011finde uygulama b\u00f6lgeyi otomatik reverse-complement ederek biti\u015ften ba\u015fa do\u011fru \u00e7evirir.</p>"
          },
          {
            title: "Amino Asit Etki S\u0131n\u0131flar\u0131 & &#127919; Focus Aral\u0131\u011f\u0131",
            tags: "synonymous missense nonsense frameshift start_lost stop_lost inframe intronic focus",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Synonymous (<code>p.Gly25=</code>):</strong> Kodon de\u011fi\u015fir ama amino asit ayn\u0131 kal\u0131r (sessiz mutasyon).</li>"
              + "<li><strong>Missense (<code>p.Arg25His</code>):</strong> Amino asit farkl\u0131 bir amino asite d\u00f6n\u00fc\u015f\u00fcr (yanl\u0131\u015f anlaml\u0131).</li>"
              + "<li><strong>Nonsense (<code>p.Glu42*</code>):</strong> Erken durdurma (Stop) kodonu olu\u015fur (anlams\u0131z mutasyon).</li>"
              + "<li><strong>Start_Lost / Stop_Lost:</strong> Ba\u015flang\u0131\u00e7 (<code>ATG</code>) veya normal Stop kodonu bozulur.</li>"
              + "<li><strong>Frameshift / Inframe_Del / Inframe_Ins:</strong> Kodlayan b\u00f6lgede 3'\u00fcn kat\u0131 olmayan indel okuma \u00e7er\u00e7evesini kayd\u0131r\u0131r (<code>Frameshift</code>); 3'\u00fcn kat\u0131 indel \u00e7er\u00e7eveyi korur (<code>Inframe</code>).</li>"
              + "<li><strong>Intronic / UTR / Non_Coding:</strong> Kodlama d\u0131\u015f\u0131 b\u00f6lge varyantlar\u0131.</li>"
              + "<li><strong>&#127919; Focus Aral\u0131\u011f\u0131:</strong> Herhangi bir Exon/Intron hap\u0131ndaki <code>&#127919;</code> simgesine basarsan\u0131z t\u00fcm \u00e7al\u0131\u015fma alan\u0131 (Kromatogram, Minimap, SNP Matrisi, KPI ve Excel d\u0131\u015fa aktar\u0131m\u0131) yaln\u0131zca o aral\u0131\u011fa kilitlenir.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "triage",
        icon: "&#127183;",
        title: "Tarama, Flag & Raporlar",
        subtitle: "2 a\u015famal\u0131 SNP teyidi, yer i\u015faretleri ve Excel/CSV/HTML \u00e7\u0131kt\u0131lar\u0131",
        cards: [
          {
            title: "2 A\u015famal\u0131 H\u0131zl\u0131 Tarama (Swipe) & Teyit Listesi",
            tags: "triage swipe h\u0131zl\u0131 tarama teyit onayl\u0131 excel artefakt",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>&#127183; H\u0131zl\u0131 Tarama:</strong> Aktif filtrelerinizdeki t\u00fcm aday SNP'ler kart destesi olarak a\u00e7\u0131l\u0131r. Her kartta kapsanan t\u00fcm \u00f6rneklerin kromatogram\u0131 ak\u0131ll\u0131 s\u0131ralan\u0131r (<code>HOM_ALT &rarr; HET &rarr; INDEL &rarr; REF</code>).</li>"
              + "<li><strong>Karar Verin:</strong> Kart\u0131 <strong>Sa\u011fa (&rarr; / D)</strong> kayd\u0131r\u0131rsan\u0131z <em>Teyit Listesi'ne al\u0131n\u0131r</em>; <strong>Sola (&larr; / A)</strong> kayd\u0131r\u0131rsan\u0131z <em>Artefakt</em> diye elenir; <strong>Z</strong> geri al\u0131r. Her karar otomatik kaydedilir.</li>"
              + "<li><strong>&#9989; Teyit Listesi:</strong> Sa\u011fa ald\u0131\u011f\u0131n\u0131z SNP'lere not d\u00fc\u015f\u00fcp kesin onay verin ve <code>&#11015; Onayl\u0131 Ger\u00e7ek SNP Excel (.xlsx)</code> ile yaln\u0131zca do\u011frulanm\u0131\u015f varyantlar\u0131n\u0131z\u0131 3 sayfal\u0131 temiz tabloya aktar\u0131n.</li>"
              + "</ol>"
          },
          {
            title: "&#128681; \u0130\u015faretler / Flagler",
            tags: "flag bookmark i\u015faret not do\u011fruland\u0131 \u015f\u00fcpheli",
            body: "<p>Herhangi bir pozisyonu veya s\u00fcr\u00fckle-se\u00e7 aral\u0131\u011f\u0131n\u0131 <strong>F</strong> k\u0131sayoluyla veya <code>&#128681; Flag Ekle</code> d\u00fc\u011fmesiyle etiketleyebilirsiniz: <code>&#9989; Do\u011fruland\u0131</code>, <code>&#9888;&#65039; \u015e\u00fcpheli</code>, <code>&#10060; Artefakt</code>, <code>&#128681; Not</code>. Flagler Minimap, Referans \u015feridi, SNP Matrisi ve Excel'in <code>Flags</code> sayfas\u0131nda g\u00f6r\u00fcn\u00fcr.</p>"
          },
          {
            title: "D\u0131\u015fa Aktar\u0131lan Dosyalar Ne \u0130\u00e7erir?",
            tags: "excel xlsx csv tsv diploid iupac html export rapor",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Excel (<code>.xlsx</code>):</strong> <code>SNP_Matrix</code> (IUPAC), <code>Variant_Details</code> (pik \u015fiddeti, Phred, <code>Sample_AB1_Pos</code>), <code>Sample_QC</code>, <code>Diploid_Matrix</code> (<code>A/A</code>, <code>C/T</code>), <code>SNP_Summary</code> (MAF, HWE, segregasyon), <code>Indel_Summary</code> + varsa <code>FR_Concordance</code>, <code>Coding_Annotations</code>, <code>Flags</code> ve <code>Triage_Review</code> sayfalar\u0131.</li>"
              + "<li><strong>Diploid CSV &amp; IUPAC CSV/TSV:</strong> R, Python, PLINK veya SPSS istatistik yaz\u0131l\u0131mlar\u0131na do\u011frudan aktar\u0131m i\u00e7in.</li>"
              + "<li><strong>\u00c7evrimd\u0131\u015f\u0131 HTML Raporu:</strong> \u0130nternet ba\u011flant\u0131s\u0131 olmadan herhangi bir taray\u0131c\u0131da a\u00e7\u0131labilen, t\u00fcm kromatogramlar\u0131 i\u00e7eren tek dosya etkile\u015fimli rapor (dan\u0131\u015fman\u0131n\u0131za veya hakemlere e-posta ile g\u00f6nderilebilir).</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "studies",
        icon: "&#128218;",
        title: "\u00c7al\u0131\u015fmalar & Gizlilik",
        subtitle: "K\u00fct\u00fcphane y\u00f6netimi, Sabit koruma, .ab1proj.json ve at\u0131f",
        cards: [
          {
            title: "Kal\u0131c\u0131 \u00c7al\u0131\u015fma K\u00fct\u00fcphanesi & Kaydetme",
            tags: "ana sayfa home kaydet save study proje k\u00fct\u00fcphane",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Kaydet (<code>Cmd/Ctrl+S</code>):</strong> Exon/Intron/CDS b\u00f6lgeleriniz, Focus aral\u0131\u011f\u0131n\u0131z, Flagleriniz, Triage kararlar\u0131n\u0131z ve g\u00f6r\u00fcn\u00fcm ayarlar\u0131n\u0131z yerel <code>projects/</code> klas\u00f6r\u00fcne kaydedilir.</li>"
              + "<li><strong>+ .ab1 Ekle:</strong> Mevcut bir \u00e7al\u0131\u015fmaya sonradan gelen yeni Sanger okumalar\u0131n\u0131 ekleyip mevcut b\u00f6lgelerinizi kaybetmeden yeniden analiz edebilirsiniz.</li>"
              + "<li><strong>Sabit (Pinned) Koruma:</strong> Sabitlenmi\u015f ana \u00e7al\u0131\u015fmalar yanl\u0131\u015fl\u0131kla silinemez veya \u00fczerine yaz\u0131lamaz. D\u00fczenlemek i\u00e7in <code>Kopyala &amp; Ekle</code> (Duplicate) ile saniyeler i\u00e7inde d\u00fczenlenebilir bir kopya olu\u015fturun.</li>"
              + "<li><strong>Ta\u015f\u0131nabilir Yedek (<code>.ab1proj.json</code>):</strong> \u00c7al\u0131\u015fman\u0131z\u0131 tek dosya olarak yedekleyip ba\u015fka bir bilgisayardaki AB1 SNP Suite'e <code>\u0130\u00e7e Aktar</code> ile aktarabilirsiniz.</li>"
              + "</ul>"
          },
          {
            title: "Akademik At\u0131f (Citation)",
            tags: "at\u0131f cite bibtex apa ris makale yay\u0131n",
            body: "<p>AB1 SNP Suite'i tez veya makalenizde kulland\u0131\u011f\u0131n\u0131zda \u00fcst \u00e7ubuktaki <strong>&#128214; At\u0131f / Cite</strong> d\u00fc\u011fmesinden <strong>BibTeX</strong>, <strong>APA (7. bask\u0131)</strong> veya <strong>RIS</strong> (EndNote/Zotero/Mendeley) format\u0131n\u0131 tek t\u0131kla kopyalayabilirsiniz.</p>"
          }
        ]
      },
      {
        id: "shortcuts",
        icon: "&#9000;&#65039;",
        title: "K\u0131sayollar & S\u00f6zl\u00fck",
        subtitle: "Klavye k\u0131sayollar\u0131 ve IUPAC / biyoinformatik s\u00f6zl\u00fc\u011f\u00fc",
        cards: [
          {
            title: "Klavye K\u0131sayollar\u0131",
            tags: "klavye k\u0131sayol shortcut tu\u015f esc cmd ctrl",
            body: "<table class=\"help-table\"><thead><tr><th>K\u0131sayol</th><th>\u0130\u015flev</th></tr></thead><tbody>"
              + "<tr><td><kbd>?</kbd></td><td>Bu Yard\u0131m &amp; E\u011fitim K\u0131lavuzunu a\u00e7</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>S</kbd></td><td>\u00c7al\u0131\u015fmay\u0131 kaydet (b\u00f6lgeler, filtreler, flagler, triage)</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>C</kbd></td><td>Kromatogramda s\u00fcr\u00fcklenip se\u00e7ilen diziyi kopyala</td></tr>"
              + "<tr><td><kbd>&larr;</kbd> / <kbd>&rarr;</kbd></td><td>\u00c7al\u0131\u015fma Alan\u0131nda \u00f6nceki/sonraki SNP &mdash; H\u0131zl\u0131 Taramada Artefakt / Teyit</td></tr>"
              + "<tr><td><kbd>A</kbd> / <kbd>D</kbd> / <kbd>Z</kbd> / <kbd>&darr;</kbd></td><td>H\u0131zl\u0131 Tarama: Ele (A), Teyit Listesine Al (D), Geri Al (Z), Atla (&darr;)</td></tr>"
              + "<tr><td><kbd>F</kbd></td><td>Aktif pozisyona veya se\u00e7ili aral\u0131\u011fa &#128681; Flag ekle</td></tr>"
              + "<tr><td><kbd>Esc</kbd></td><td>A\u00e7\u0131k pencereyi (modal) kapat veya se\u00e7imi temizle</td></tr>"
              + "</tbody></table>"
          },
          {
            title: "IUPAC Heterozigot Kod Tablosu",
            tags: "iupac r y s w k m heterozigot baz kodlar\u0131",
            body: "<table class=\"help-table\"><thead><tr><th>Kod</th><th>Aleller</th><th>Kod</th><th>Aleller</th></tr></thead><tbody>"
              + "<tr><td><code>R</code></td><td><strong>A / G</strong> (P\u00fcrin)</td><td><code>Y</code></td><td><strong>C / T</strong> (Pirimidin)</td></tr>"
              + "<tr><td><code>S</code></td><td><strong>G / C</strong> (G\u00fc\u00e7l\u00fc)</td><td><code>W</code></td><td><strong>A / T</strong> (Zay\u0131f)</td></tr>"
              + "<tr><td><code>K</code></td><td><strong>G / T</strong> (Keto)</td><td><code>M</code></td><td><strong>A / C</strong> (Amino)</td></tr>"
              + "</tbody></table>"
          },
          {
            title: "K\u0131sa Biyoinformatik S\u00f6zl\u00fck",
            tags: "s\u00f6zl\u00fck abif phred maf hwe hgvs",
            body: "<ul class=\"help-list\">"
              + "<li><strong>ABIF (<code>.ab1</code>):</strong> Applied Biosystems kapiler Sanger dizileme ham kromatogram dosya format\u0131.</li>"
              + "<li><strong>Phred (Q):</strong> Logaritmik hata olas\u0131l\u0131\u011f\u0131 skoru: Q20 = 1/100 hata (%99), Q30 = 1/1000 (%99.9), Q40 = 1/10000 (%99.99).</li>"
              + "<li><strong>MAF:</strong> Min\u00f6r Alel Frekans\u0131 (pop\u00fclasyonda daha az g\u00f6r\u00fclen alelin oran\u0131).</li>"
              + "<li><strong>HGVS <code>c.</code> / <code>p.</code>:</strong> Kodlayan DNA (<code>c.75G&gt;A</code>) ve protein (<code>p.Arg25His</code>, <code>p.Gly25=</code>, <code>p.Glu42*</code>) standart varyant g\u00f6sterimi.</li>"
              + "</ul>"
          }
        ]
      }
    ],
    en: [
      {
        id: "quickstart",
        icon: "&#128640;",
        title: "Quick Start",
        subtitle: "5 steps from raw .ab1 traces to publication-ready SNPs",
        cards: [
          {
            title: "What is AB1 SNP Suite?",
            tags: "overview intro about ab1 sanger",
            body: "<p><strong>AB1 SNP Suite</strong> is a zero-dependency, <strong>100% local &amp; offline</strong> bioinformatics application that parses Sanger sequencing (<code>.ab1</code> / ABIF) chromatograms, aligns them to a reference FASTA, calls homozygous SNPs, heterozygous double peaks (IUPAC), and indels, and provides an interactive multi-sample chromatogram comparator and amino acid translator.</p>"
              + "<div class=\"help-callout help-callout-info\"><strong>Privacy Guarantee:</strong> Your sequencing traces never leave your computer. All alignment, calling, and report generation run locally.</div>"
          },
          {
            title: "Step-by-Step Core Workflow",
            tags: "workflow steps start upload analyze fasta",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>Create or Open a Study:</strong> From Home, click <code>+ Start New Study</code> (or try <code>Create Demo Study</code>). Provide one reference <code>.fasta</code> and any number of <code>.ab1</code> files.</li>"
              + "<li><strong>Review Sample QC:</strong> Check alignment strand (<code>+ FWD</code> / <code>- RC</code>), trimmed length, mean Phred quality, and reference coverage span.</li>"
              + "<li><strong>Define Regions (Exon / Intron / CDS):</strong> Optionally add Exon/CDS intervals with reading frame (<code>+1/+2/+3</code>) and strand (<code>+/-</code>) for <strong>live codon &amp; amino acid translation</strong>.</li>"
              + "<li><strong>Verify Chromatograms:</strong> Click any variant row in the SNP Matrix or use <strong>Quick Swipe Triage</strong> to rapidly curate true SNPs into your <strong>Confirmed List</strong>.</li>"
              + "<li><strong>Save &amp; Export:</strong> Press <code>Cmd/Ctrl+S</code> to save your study; export multi-sheet Excel (<code>.xlsx</code>), Diploid/IUPAC CSV, publication-ready <strong>SVG/PNG</strong> trace figures, or a standalone <strong>offline HTML</strong> report.</li>"
              + "</ol>"
          },
          {
            title: "3 Main View Tabs",
            tags: "tabs workspace triage confirm views",
            body: "<ul class=\"help-list\">"
              + "<li><strong>&#128202; Workspace:</strong> Complete analysis hub: Sample QC, Exon/CDS Region Manager, Focus Range, SNP Matrix, Interactive Chromatogram Comparator, Amino Acid panel, and Flags panel.</li>"
              + "<li><strong>&#127183; Quick Swipe Triage:</strong> Presents every candidate SNP matching your active Workspace filters as a rapid review deck: swipe right to Confirm Queue, left to Artifact.</li>"
              + "<li><strong>&#9989; Confirmed List:</strong> Final verification table for right-swiped SNPs with notes and 1-click export of <strong>Confirmed Real SNPs Only</strong> (Excel &amp; CSV).</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "chromatogram",
        icon: "&#128200;",
        title: "Chromatogram & Viewer",
        subtitle: "Interactive trace controls, numbering modes & selection tools",
        cards: [
          {
            title: "Core Chromatogram Controls",
            tags: "zoom gain y-gain x-zoom stacked overlay rc view auto-scale phred minimap",
            body: "<ul class=\"help-list\">"
              + "<li><strong>X-Zoom (0.15x &ndash; 4.0x):</strong> Keeps the viewport 100% wide while smoothly zooming horizontally; zoom out to inspect 200+ bp at once with adaptive ruler ticks.</li>"
              + "<li><strong>Y-Gain &amp; Auto-Scale Y:</strong> Scales trace peak heights. Enable <code>Auto-Scale Y</code> to normalize each sample's visible peaks independently (ideal for low-signal traces).</li>"
              + "<li><strong>Stacked vs Overlay:</strong> <code>Stacked</code> displays one chromatogram track per sample; <code>Overlay</code> superimposes selected traces on a single shared axis.</li>"
              + "<li><strong>RC View (3'&rarr;5'):</strong> Flips the entire view, reference sequence, and base calls into reverse-complement orientation on the fly.</li>"
              + "<li><strong>Track Presets (Representative / Variant Only / All):</strong> declutter large cohorts by showing one representative per genotype or only variant-carrying samples at the active locus.</li>"
              + "<li><strong>Overview Minimap:</strong> Displays the full reference span, Exon/Intron bands, SNP ticks, and Flag markers; click or drag to jump anywhere instantly.</li>"
              + "</ul>"
          },
          {
            title: "3 Coordinate Numbering Modes",
            tags: "coordinate numbering ref pos own ab1 region pos",
            body: "<ul class=\"help-list\">"
              + "<li><strong>1. Reference Order (Ref Pos):</strong> 1-based reference FASTA coordinates across all tracks (default).</li>"
              + "<li><strong>2. Sample's Own Order (Own AB1 Pos):</strong> Displays each sample's native 1-based base index inside its original <code>.ab1</code> file (matches FinchTV / SnapGene exactly).</li>"
              + "<li><strong>3. Region / Exon-Intron Order (Region Pos):</strong> Displays relative coordinates inside the active Exon/CDS/Intron region (respecting custom <code>Start #</code> offset).</li>"
              + "</ul>"
          },
          {
            title: "Drag-to-Select, Motif Search, Peak Inspector & PNG/SVG",
            tags: "drag select copy fasta motif iupac peak inspector png svg",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Drag-to-Select:</strong> Click and drag across any sample track or sticky reference header to inspect span length, GC%, and native AB1 range. Use <code>Copy Seq</code>, <code>Copy RC</code>, <code>Copy FASTA / Multi-FASTA</code>, <code>Focus Selection</code>, or <code>Flag Selection</code>.</li>"
              + "<li><strong>Motif Search:</strong> Finds primer or restriction motifs across the reference (supports IUPAC ambiguity codes and reverse-complement matching).</li>"
              + "<li><strong>Peak Inspector:</strong> Click any base in the chromatogram to inspect raw A/C/G/T signal heights, secondary peak ratio, Phred score, and live codon/AA effect.</li>"
              + "<li><strong>PNG / SVG Export:</strong> Export crisp high-DPI PNG or editable vector SVG figures for manuscripts and slides.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "variants",
        icon: "&#129516;",
        title: "Variant Calling & F/R",
        subtitle: "Phred cutoff, heterozygous ratio, F/R concordance & HWE/Segregation",
        cards: [
          {
            title: "Live Threshold Parameters",
            tags: "phred secondary ratio mott trim het heterozygous quality",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Min Phred (default 20):</strong> Q20 = 99% base accuracy, Q30 = 99.9%. Bases below threshold are masked as <code>LOW_QUAL (N)</code> to suppress noise.</li>"
              + "<li><strong>Min Secondary Peak Ratio (default 0.25):</strong> When the second-highest local peak reaches &ge;25% of the primary peak height, the call is classified as <strong>Heterozygous (IUPAC)</strong> (e.g., A+G &rarr; <code>R</code>).</li>"
              + "<li><strong>Mott End Trimming (default 0.05):</strong> Automatically trims low-quality 5' and 3' Sanger read tails prior to banded semi-global alignment.</li>"
              + "</ul>"
          },
          {
            title: "Forward + Reverse (F/R) Strand Pairing",
            tags: "f/r forward reverse concordance strand pair",
            body: "<p>Forward and reverse reads from the same sample (<code>Sample01_F</code> / <code>Sample01_R</code>, <code>-FWD</code>/<code>-REV</code>, <code>_Forward</code>/<code>_Reverse</code>, <code>_1F</code>/<code>_1R</code>) are automatically paired. Reverse traces are reverse-complemented so forward and reverse peaks align pixel-for-pixel.</p>"
              + "<ul class=\"help-list\">"
              + "<li><span class=\"fr-pill fr-concordant\">&#10003; F/R</span> <strong>CONCORDANT:</strong> Both forward and reverse reads agree on the exact genotype &mdash; highest validation confidence.</li>"
              + "<li><span class=\"fr-pill fr-discordant\">&#9888; F/R</span> <strong>DISCORDANT:</strong> Forward and reverse strands disagree &mdash; visually inspect chromatogram traces for dye blobs or single-strand noise.</li>"
              + "<li><span class=\"fr-pill fr-single\">1x</span> <strong>Single Strand:</strong> Covered by only one strand at this locus.</li>"
              + "</ul>"
          },
          {
            title: "Segregation, HWE & Homopolymer Badges",
            tags: "segregation hwe all_3_genotypes hom_alt het_only suspect_het_excess indel homopolymer poly",
            body: "<ul class=\"help-list\">"
              + "<li><strong>ALL_3_GENOTYPES:</strong> All 3 Mendelian genotypes (Ref/Ref, Ref/Alt, Alt/Alt) are observed across samples.</li>"
              + "<li><strong>HOM_ALT_CONFIRMED:</strong> At least one sample carries a clean homozygous alternate genotype (Alt/Alt).</li>"
              + "<li><strong>FIXED_ALT:</strong> All covered samples carry the alternate allele relative to the reference sequence.</li>"
              + "<li><strong>HET_ONLY:</strong> Only heterozygous calls observed (could be a rare SNP or a paralog / co-amplification artifact).</li>"
              + "<li><strong>SUSPECT_HET_EXCESS (HWE):</strong> Significant heterozygote excess relative to Hardy-Weinberg equilibrium &mdash; verify primer specificity.</li>"
              + "<li><strong>Poly-G&times;8 / Meaningful Indels:</strong> Flags indels inside homopolymer runs; <code>Meaningful Indels</code> filters for indels present in &ge;2 samples and &ge;5% of covered samples.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "coding",
        icon: "&#129514;",
        title: "Exon/CDS & Amino Acids",
        subtitle: "Reading frames (+1/+2/+3), strands (+/-), codon translation & Focus",
        cards: [
          {
            title: "How to Enable Amino Acid Translation in Your Study",
            tags: "exon cds amino acid codon translation how to frame strand",
            body: "<ol class=\"help-steps\">"
              + "<li>In the <strong>Regions (Exon / Intron / CDS)</strong> bar, enter a name (e.g., <code>Exon 1</code>) and choose type <strong><code>Exon</code></strong> or <strong><code>CDS</code></strong>.</li>"
              + "<li>Enter the 1-based reference <strong>Start</strong> and <strong>End</strong> positions (or drag on the chromatogram and click <code>From Selection</code>).</li>"
              + "<li>Select the coding <strong>Frame (<code>+1</code>, <code>+2</code>, <code>+3</code>)</strong> and <strong>Strand (<code>+</code>, <code>-</code>)</strong>, then click <code>+ Add Region</code>.</li>"
              + "<li>The <strong>Codon / AA</strong> column in the SNP Matrix, Peak Inspector, and Quick Swipe cards update <strong>instantly</strong> (no re-alignment needed).</li>"
              + "</ol>"
          },
          {
            title: "Understanding Reading Frame (+1 / +2 / +3) & Strand (+/-)",
            tags: "frame +1 +2 +3 strand atg codon phase",
            body: "<p>Uses the Standard Genetic Code (NCBI Table 1). Given region sequence <code>ATGGCCTAG...</code>:</p>"
              + "<div class=\"help-code-box\">"
              + "<div><strong>Frame +1:</strong> <code>ATG</code> | <code>GCC</code> | <code>TAG</code> &rarr; Met - Ala - * (starts at base 1)</div>"
              + "<div><strong>Frame +2:</strong> A | <code>TGG</code> | <code>CCT</code> | AG &rarr; Trp - Pro (skips 1 base &mdash; phase 1 exon boundary)</div>"
              + "<div><strong>Frame +3:</strong> AT | <code>GGC</code> | <code>CTA</code> | G &rarr; Gly - Leu (skips 2 bases &mdash; phase 2 exon boundary)</div>"
              + "</div>"
              + "<p style=\"margin-top:8px;\"><strong>Strand:</strong> Choose <code>+</code> if the gene is encoded 5'&rarr;3' on your reference FASTA, or <code>-</code> if encoded on the reverse-complement strand (translated automatically from End down to Start).</p>"
          },
          {
            title: "Consequence Classes & &#127919; Focus Range",
            tags: "synonymous missense nonsense frameshift start_lost stop_lost inframe intronic focus",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Synonymous (<code>p.Gly25=</code>):</strong> Codon changes without altering the encoded amino acid.</li>"
              + "<li><strong>Missense (<code>p.Arg25His</code>):</strong> Substitutes one amino acid for another.</li>"
              + "<li><strong>Nonsense (<code>p.Glu42*</code>):</strong> Introduces a premature termination (Stop) codon.</li>"
              + "<li><strong>Start_Lost / Stop_Lost:</strong> Disrupts the start codon (<code>ATG</code>) or native stop codon.</li>"
              + "<li><strong>Frameshift / Inframe_Del / Inframe_Ins:</strong> Coding indels not divisible by 3 cause a <code>Frameshift</code>; multiples of 3 preserve the frame (<code>Inframe</code>).</li>"
              + "<li><strong>Intronic / UTR / Non_Coding:</strong> Variants outside coding Exon/CDS intervals.</li>"
              + "<li><strong>&#127919; Focus Range:</strong> Click <code>&#127919;</code> on any region pill (or enter Start&ndash;End) to scope Chromatograms, Minimap, SNP Matrix, KPIs, and exports strictly to that interval.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "triage",
        icon: "&#127183;",
        title: "Triage, Flags & Exports",
        subtitle: "2-stage SNP confirmation, bookmarks & Excel/CSV/HTML outputs",
        cards: [
          {
            title: "2-Stage Quick Swipe Triage & Confirmed List",
            tags: "triage swipe confirm confirmed excel artifact",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>&#127183; Quick Swipe Triage:</strong> Queues every candidate SNP from your active Workspace filters into a rapid card deck with smart-sorted traces (<code>HOM_ALT &rarr; HET &rarr; INDEL &rarr; REF</code>).</li>"
              + "<li><strong>Decide Fast:</strong> Swipe or press <strong>Right (&rarr; / D)</strong> to queue for confirmation, <strong>Left (&larr; / A)</strong> to reject as Artifact, or <strong>Z</strong> to Undo. Every decision auto-saves.</li>"
              + "<li><strong>&#9989; Confirmed List:</strong> Review queued SNPs, add curation notes, and click <code>&#11015; Confirmed Real SNPs Excel (.xlsx)</code> to export a clean 3-sheet workbook containing <strong>only verified SNPs</strong>.</li>"
              + "</ol>"
          },
          {
            title: "&#128681; Flags / Bookmarks",
            tags: "flag bookmark note verified suspect",
            body: "<p>Press <strong>F</strong> or click <code>&#128681; Add Flag</code> to bookmark any locus or dragged interval as <code>&#9989; Verified</code>, <code>&#9888;&#65039; Suspect</code>, <code>&#10060; Artifact</code>, or <code>&#128681; Note</code>. Flags appear on the Minimap, Sticky Reference, SNP Matrix, and Excel <code>Flags</code> sheet.</p>"
          },
          {
            title: "Export Formats Explained",
            tags: "excel xlsx csv tsv diploid iupac html export report",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Excel (<code>.xlsx</code>):</strong> Multi-sheet styled workbook with <code>SNP_Matrix</code> (IUPAC), <code>Variant_Details</code> (peak heights, Phred, <code>Sample_AB1_Pos</code>), <code>Sample_QC</code>, <code>Diploid_Matrix</code> (<code>A/A</code>, <code>C/T</code>), <code>SNP_Summary</code> (MAF, HWE), <code>Indel_Summary</code>, plus optional <code>FR_Concordance</code>, <code>Coding_Annotations</code>, <code>Flags</code>, and <code>Triage_Review</code> sheets.</li>"
              + "<li><strong>Diploid CSV &amp; IUPAC CSV/TSV:</strong> Ready for downstream R, Python, PLINK, or SPSS statistical workflows.</li>"
              + "<li><strong>Offline Single-File HTML:</strong> Zero external links or CDNs &mdash; share interactive chromatograms with collaborators or reviewers as a single self-contained file.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "studies",
        icon: "&#128218;",
        title: "Studies & Privacy",
        subtitle: "Multi-study library, Pinned protection, .ab1proj.json & citation",
        cards: [
          {
            title: "Persistent Study Library & Saving",
            tags: "home save study project library pinned duplicate",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Save (<code>Cmd/Ctrl+S</code>):</strong> Persists Exon/CDS regions, Focus Range, Flags, Triage decisions, and view settings in your local <code>projects/</code> library.</li>"
              + "<li><strong>+ Add .ab1:</strong> Append newly sequenced <code>.ab1</code> files to an existing study without losing your curated regions or flags.</li>"
              + "<li><strong>Pinned Study Protection:</strong> Pinned studies cannot be deleted or overwritten directly. Click <code>Duplicate</code> to create an editable working copy in one click.</li>"
              + "<li><strong>Portable Bundle (<code>.ab1proj.json</code>):</strong> Export a complete study (FASTA + traces + UI annotations) to back up or import on another machine.</li>"
              + "</ul>"
          },
          {
            title: "Academic Citation",
            tags: "cite citation bibtex apa ris paper manuscript",
            body: "<p>If you use AB1 SNP Suite in a thesis or publication, click <strong>&#128214; Cite</strong> in the top bar (or run <code>ab1-snp cite</code> in the terminal) to copy ready-to-paste <strong>BibTeX</strong>, <strong>APA (7th ed.)</strong>, or <strong>RIS</strong> references.</p>"
          }
        ]
      },
      {
        id: "shortcuts",
        icon: "&#9000;&#65039;",
        title: "Shortcuts & Glossary",
        subtitle: "Keyboard shortcuts, IUPAC codes & bioinformatics glossary",
        cards: [
          {
            title: "Keyboard Shortcuts",
            tags: "keyboard shortcut key esc cmd ctrl",
            body: "<table class=\"help-table\"><thead><tr><th>Shortcut</th><th>Action</th></tr></thead><tbody>"
              + "<tr><td><kbd>?</kbd></td><td>Open this Help &amp; User Guide modal</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>S</kbd></td><td>Save study (regions, filters, flags, triage)</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>C</kbd></td><td>Copy dragged sequence selection from chromatogram</td></tr>"
              + "<tr><td><kbd>&larr;</kbd> / <kbd>&rarr;</kbd></td><td>Prev / Next SNP in Workspace &mdash; Reject / Queue in Triage</td></tr>"
              + "<tr><td><kbd>A</kbd> / <kbd>D</kbd> / <kbd>Z</kbd> / <kbd>&darr;</kbd></td><td>Triage: Artifact (A), Confirm Queue (D), Undo (Z), Skip (&darr;)</td></tr>"
              + "<tr><td><kbd>F</kbd></td><td>Add &#128681; Flag at active locus or drag selection</td></tr>"
              + "<tr><td><kbd>Esc</kbd></td><td>Close open modal or clear active drag selection</td></tr>"
              + "</tbody></table>"
          },
          {
            title: "IUPAC Heterozygous Ambiguity Codes",
            tags: "iupac r y s w k m heterozygous base codes",
            body: "<table class=\"help-table\"><thead><tr><th>Code</th><th>Alleles</th><th>Code</th><th>Alleles</th></tr></thead><tbody>"
              + "<tr><td><code>R</code></td><td><strong>A / G</strong> (Purine)</td><td><code>Y</code></td><td><strong>C / T</strong> (Pyrimidine)</td></tr>"
              + "<tr><td><code>S</code></td><td><strong>G / C</strong> (Strong)</td><td><code>W</code></td><td><strong>A / T</strong> (Weak)</td></tr>"
              + "<tr><td><code>K</code></td><td><strong>G / T</strong> (Keto)</td><td><code>M</code></td><td><strong>A / C</strong> (Amino)</td></tr>"
              + "</tbody></table>"
          },
          {
            title: "Quick Bioinformatics Glossary",
            tags: "glossary abif phred maf hwe hgvs",
            body: "<ul class=\"help-list\">"
              + "<li><strong>ABIF (<code>.ab1</code>):</strong> Applied Biosystems capillary Sanger sequencing trace file format.</li>"
              + "<li><strong>Phred (Q):</strong> Logarithmic base-call error score: Q20 = 99% accuracy, Q30 = 99.9%, Q40 = 99.99%.</li>"
              + "<li><strong>MAF:</strong> Minor Allele Frequency across covered samples at a variant locus.</li>"
              + "<li><strong>HGVS <code>c.</code> / <code>p.</code>:</strong> Standard coding DNA (<code>c.75G&gt;A</code>) and protein (<code>p.Arg25His</code>, <code>p.Gly25=</code>, <code>p.Glu42*</code>) variant notation.</li>"
              + "</ul>"
          }
        ]
      }
    ],

    de: [
      {
        id: "quickstart",
        icon: "&#128640;",
        title: "Schnellstart",
        subtitle: "In 5 Schritten von rohen .ab1-Spuren zu publikationsreifen SNPs",
        cards: [
          {
            title: "Was ist AB1 SNP Suite?",
            tags: "uebersicht einleitung ab1 sanger",
            body: "<p><strong>AB1 SNP Suite</strong> ist eine abh\u00e4ngigkeitsfreie, <strong>100% lokale &amp; offline</strong> lauff\u00e4hige Bioinformatik-Anwendung zum Parsen von Sanger-Chromatogrammen (<code>.ab1</code> / ABIF), Referenz-Alignment, Erkennen homozygoter SNPs, heterozygoter Doppelpeaks (IUPAC) und Indels sowie zum interaktiven Multi-Proben-Spurenvergleich und Aminos\u00e4ure-\u00dcbersetzung.</p>"
              + "<div class=\"help-callout help-callout-info\"><strong>Datenschutzgarantie:</strong> Ihre Sequenzierdaten verlassen niemals Ihren Computer. Alle Analysen und Exporte erfolgen rein lokal.</div>"
          },
          {
            title: "Schritt-f\u00fcr-Schritt-Arbeitsablauf",
            tags: "workflow schritte starten hochladen analyse fasta",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>Studie erstellen oder \u00f6ffnen:</strong> Klicken Sie auf der Startseite auf <code>+ Neue Studie starten</code> (oder testen Sie <code>Demo-Studie erstellen</code>). Laden Sie eine Referenz-<code>.fasta</code> und beliebig viele <code>.ab1</code>-Dateien hoch.</li>"
              + "<li><strong>Proben-QC pr\u00fcfen:</strong> Kontrollieren Sie Ausrichtung (<code>+ FWD</code> / <code>- RC</code>), getrimmte L\u00e4nge, mittleren Phred-Wert und Referenzabdeckung.</li>"
              + "<li><strong>Regionen (Exon / Intron / CDS) definieren:</strong> F\u00fcgen Sie optional Exon/CDS-Bereiche mit Leserahmen (<code>+1/+2/+3</code>) und Strang (<code>+/-</code>) f\u00fcr die <strong>Live-Kodon- &amp; Aminos\u00e4ure-\u00dcbersetzung</strong> hinzu.</li>"
              + "<li><strong>Chromatogramme verifizieren:</strong> Klicken Sie in der SNP-Matrix auf eine Position oder nutzen Sie die <strong>Schnell-Triage (Swipe)</strong>, um echte SNPs in die <strong>Best\u00e4tigungsliste</strong> zu \u00fcbernehmen.</li>"
              + "<li><strong>Speichern &amp; Exportieren:</strong> Speichern Sie mit <code>Cmd/Ctrl+S</code>; exportieren Sie mehrbl\u00e4ttrige Excel-Dateien (<code>.xlsx</code>), Diploid/IUPAC-CSV, <strong>SVG/PNG</strong>-Abbildungen oder einen eigenst\u00e4ndigen <strong>Offline-HTML-Bericht</strong>.</li>"
              + "</ol>"
          },
          {
            title: "3 Hauptansichten",
            tags: "tabs arbeitsbereich triage bestaetigung ansichten",
            body: "<ul class=\"help-list\">"
              + "<li><strong>&#128202; Arbeitsbereich:</strong> Komplette Analyseoberfl\u00e4che mit Proben-QC, Exon/CDS-Manager, Fokusbereich, SNP-Matrix, Chromatogramm-Vergleicher und Flag-Panel.</li>"
              + "<li><strong>&#127183; Schnell-Triage (Swipe):</strong> Pr\u00e4sentiert alle Kandidaten-SNPs Ihrer aktiven Filter als Kartenstapel: nach rechts wischen f\u00fcr Best\u00e4tigungsliste, nach links f\u00fcr Artefakt.</li>"
              + "<li><strong>&#9989; Best\u00e4tigungsliste:</strong> Endkontrolle aller rechts gewischten SNPs mit Notizen und 1-Klick-Export <strong>nur best\u00e4tigter echter SNPs</strong> (Excel &amp; CSV).</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "chromatogram",
        icon: "&#128200;",
        title: "Chromatogramm & Viewer",
        subtitle: "Interaktive Spurensteuerung, Koordinatenmodi & Auswahlwerkzeuge",
        cards: [
          {
            title: "Zentrale Chromatogramm-Steuerung",
            tags: "zoom gain y-gain x-zoom stacked overlay rc view auto-scale phred minimap",
            body: "<ul class=\"help-list\">"
              + "<li><strong>X-Zoom (0.15x &ndash; 4.0x):</strong> Beh\u00e4lt 100% Fensterbreite bei und zeigt beim Herauszoomen bis zu 200+ bp gleichzeitig mit adaptivem Lineal.</li>"
              + "<li><strong>Y-Gain &amp; Auto-Skala Y:</strong> Skaliert die Peakh\u00f6he. <code>Auto-Skala Y</code> normalisiert jede Probe im sichtbaren Fenster unabh\u00e4ngig (ideal f\u00fcr schwache Signale).</li>"
              + "<li><strong>Gestapelt vs. \u00dcberlagert:</strong> <code>Gestapelt</code> zeigt jede Probe in einer eigenen Spur; <code>\u00dcberlagert</code> legt ausgew\u00e4hlte Spuren \u00fcbereinander.</li>"
              + "<li><strong>RC-Ansicht (3'&rarr;5'):</strong> Spiegelt Chromatogramm, Referenz und Basenbeschriftungen sofort in die Reverse-Complement-Orientierung.</li>"
              + "<li><strong>Spur-Voreinstellungen (Repr\u00e4sentativ / Nur Varianten / Alle):</strong> Reduziert gro\u00dfe Kohorten \u00fcbersichtlich auf repr\u00e4sentative Genotypen oder Varianten-Tr\u00e4ger.</li>"
              + "<li><strong>\u00dcbersichts-Minimap:</strong> Zeigt Gesamtreferenz, Exon/Intron-B\u00e4nder, SNPs und Flags; Klicken oder Ziehen springt direkt zur Position.</li>"
              + "</ul>"
          },
          {
            title: "3 Koordinaten- / Nummerierungsmodi",
            tags: "koordinaten nummerierung ref pos own ab1 region pos",
            body: "<ul class=\"help-list\">"
              + "<li><strong>1. Referenz-Reihenfolge (Ref Pos):</strong> 1-basierte Koordinaten der Referenz-FASTA (Standard).</li>"
              + "<li><strong>2. Eigene AB1-Reihenfolge (Own AB1 Pos):</strong> Zeigt f\u00fcr jede Probe den originalen 1-basierten Basenindex aus der <code>.ab1</code>-Datei (wie in FinchTV / SnapGene).</li>"
              + "<li><strong>3. Region / Exon-Intron (Region Pos):</strong> Relative Koordinaten innerhalb der aktiven Exon/CDS/Intron-Region (inkl. <code>Start-Nr.</code>-Offset).</li>"
              + "</ul>"
          },
          {
            title: "Markieren, Motivsuche, Peak-Inspektor & PNG/SVG",
            tags: "auswahl kopieren fasta motiv iupac peak inspektor png svg",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Ziehen zum Ausw\u00e4hlen:</strong> Ziehen Sie \u00fcber eine Spur oder die Referenzleiste, um L\u00e4nge, GC% und AB1-Spanne anzuzeigen und per <code>Seq kopieren</code>, <code>RC kopieren</code>, <code>FASTA</code>, <code>Auswahl fokussieren</code> oder <code>Auswahl markieren</code> weiterzuverarbeiten.</li>"
              + "<li><strong>Motivsuche:</strong> Findet Primer- oder Restriktionsmotive inkl. IUPAC-Codes und Reverse-Complement.</li>"
              + "<li><strong>Peak-Inspektor:</strong> Ein Klick auf eine Base zeigt A/C/G/T-Signalh\u00f6hen, Sekund\u00e4rpeak-Ratio, Phred-Wert und Live-Kodon/AS-Auswirkung.</li>"
              + "<li><strong>PNG / SVG Export:</strong> Hochaufl\u00f6sende PNG- oder Vektor-SVG-Grafiken f\u00fcr Publikationen.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "variants",
        icon: "&#129516;",
        title: "Varianten-Calling & F/R",
        subtitle: "Phred-Schwelle, Het-Verh\u00e4ltnis, F/R-Konkordanz & HWE/Segregation",
        cards: [
          {
            title: "Live-Schwellenwerte",
            tags: "phred sekundaerpeak ratio mott trim het heterozygot qualitaet",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Min. Phred (Standard 20):</strong> Q20 = 99% Genauigkeit, Q30 = 99.9%. Basen darunter werden als <code>LOW_QUAL (N)</code> maskiert.</li>"
              + "<li><strong>Min. Sekund\u00e4rpeak-Ratio (Standard 0.25):</strong> Erreicht der zweith\u00f6chste lokale Peak &ge;25% des Hauptpeaks, wird ein <strong>Heterozygot (IUPAC)</strong> aufgerufen (z.B. A+G &rarr; <code>R</code>).</li>"
              + "<li><strong>Mott-Endtrimming (Standard 0.05):</strong> Schneidet qualitativ schwache 5'- und 3'-Enden vor dem Alignment automatisch ab.</li>"
              + "</ul>"
          },
          {
            title: "Forward + Reverse (F/R) Strang-Paarung",
            tags: "f/r forward reverse konkordanz doppelstrang paar",
            body: "<p>Vorw\u00e4rts- und R\u00fcckw\u00e4rts-Reads derselben Probe (<code>Sample01_F</code> / <code>Sample01_R</code>, <code>-FWD</code>/<code>-REV</code>, <code>_Forward</code>/<code>_Reverse</code>, <code>_1F</code>/<code>_1R</code>) werden automatisch gepaart und pixelgenau abgeglichen.</p>"
              + "<ul class=\"help-list\">"
              + "<li><span class=\"fr-pill fr-concordant\">&#10003; F/R</span> <strong>CONCORDANT:</strong> Beide Str\u00e4nge best\u00e4tigen exakt denselben Genotyp &mdash; h\u00f6chste Sicherheit.</li>"
              + "<li><span class=\"fr-pill fr-discordant\">&#9888; F/R</span> <strong>DISCORDANT:</strong> Vorw\u00e4rts- und R\u00fcckw\u00e4rtsstrang weichen ab &mdash; im Chromatogramm visuell pr\u00fcfen.</li>"
              + "<li><span class=\"fr-pill fr-single\">1x</span> <strong>Einzelstrang:</strong> Nur ein Strang deckt diese Position ab.</li>"
              + "</ul>"
          },
          {
            title: "Segregation, HWE & Homopolymer-Hinweise",
            tags: "segregation hwe all_3_genotypes hom_alt het_only suspect_het_excess indel homopolymer poly",
            body: "<ul class=\"help-list\">"
              + "<li><strong>ALL_3_GENOTYPES:</strong> Alle 3 Mendelschen Genotypen (Ref/Ref, Ref/Alt, Alt/Alt) liegen vor.</li>"
              + "<li><strong>HOM_ALT_CONFIRMED:</strong> Mindestens eine Probe ist klar homozygot alternativ (Alt/Alt).</li>"
              + "<li><strong>FIXED_ALT:</strong> Alle abgedeckten Proben tragen das Alternativ-Allel gegen\u00fcber der Referenz.</li>"
              + "<li><strong>HET_ONLY / SUSPECT_HET_EXCESS (HWE):</strong> Nur Heterozygote oder signifikanter Heterozygoten-\u00dcberschuss (Hardy-Weinberg-Warnung &mdash; Paralog/Primer pr\u00fcfen).</li>"
              + "<li><strong>Poly-G&times;8 / Sinnvolle Indels:</strong> Markiert Homopolymer-L\u00e4ufe; <code>Sinnvolle Indels</code> filtert nach &ge;2 Proben und &ge;5% H\u00e4ufigkeit.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "coding",
        icon: "&#129514;",
        title: "Exon/CDS & Aminos\u00e4uren",
        subtitle: "Leserahmen (+1/+2/+3), Strang (+/-), Kodon-\u00dcbersetzung & Fokus",
        cards: [
          {
            title: "Aminos\u00e4ure-\u00dcbersetzung in Ihrer Studie aktivieren",
            tags: "exon cds aminosaeure kodon uebersetzung leserahmen strang",
            body: "<ol class=\"help-steps\">"
              + "<li>Geben Sie in der Leiste <strong>Regionen (Exon / Intron / CDS)</strong> einen Namen (<code>Exon 1</code>) ein und w\u00e4hlen Sie den Typ <strong><code>Exon</code></strong> oder <strong><code>CDS</code></strong>.</li>"
              + "<li>Tragen Sie <strong>Start</strong> und <strong>Ende</strong> auf der Referenz ein (oder markieren Sie im Chromatogramm und klicken Sie auf <code>Aus Auswahl</code>).</li>"
              + "<li>W\u00e4hlen Sie <strong>Leserahmen (<code>+1</code>, <code>+2</code>, <code>+3</code>)</strong> sowie <strong>Strang (<code>+</code>, <code>-</code>)</strong> und klicken Sie auf <code>+ Region hinzuf\u00fcgen</code>.</li>"
              + "<li>Die Spalte <strong>Kodon / AS</strong> in der SNP-Matrix, der Peak-Inspektor und die Triage-Karten aktualisieren sich <strong>sofort live</strong>.</li>"
              + "</ol>"
          },
          {
            title: "Leserahmen (+1 / +2 / +3) & Strang (+ / -) verstehen",
            tags: "frame leserahmen +1 +2 +3 strang atg kodon phase",
            body: "<p>Verwendet den Standard-Genetischen Code (NCBI Tabelle 1). Beispielsequenz <code>ATGGCCTAG...</code>:</p>"
              + "<div class=\"help-code-box\">"
              + "<div><strong>Frame +1:</strong> <code>ATG</code> | <code>GCC</code> | <code>TAG</code> &rarr; Met - Ala - * (ab Base 1)</div>"
              + "<div><strong>Frame +2:</strong> A | <code>TGG</code> | <code>CCT</code> | AG &rarr; Trp - Pro (\u00fcberspringt 1 Base &mdash; Exon-Phase 1)</div>"
              + "<div><strong>Frame +3:</strong> AT | <code>GGC</code> | <code>CTA</code> | G &rarr; Gly - Leu (\u00fcberspringt 2 Basen &mdash; Exon-Phase 2)</div>"
              + "</div>"
              + "<p style=\"margin-top:8px;\"><strong>Strang:</strong> W\u00e4hlen Sie <code>+</code> f\u00fcr 5'&rarr;3'-Kodierung auf Ihrer Referenz-FASTA oder <code>-</code> f\u00fcr den Gegenstrang (wird automatisch reverse-komplementiert).</p>"
          },
          {
            title: "Folgeklassen & &#127919; Fokusbereich",
            tags: "synonymous missense nonsense frameshift start_lost stop_lost inframe intronic focus",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Synonymous (<code>p.Gly25=</code>):</strong> Stille Mutation ohne Aminos\u00e4urewechsel.</li>"
              + "<li><strong>Missense (<code>p.Arg25His</code>):</strong> Aminos\u00e4ure-Austausch.</li>"
              + "<li><strong>Nonsense (<code>p.Glu42*</code>):</strong> Vorzeitiges Stop-Kodon.</li>"
              + "<li><strong>Start_Lost / Stop_Lost:</strong> Verlust des Start- (<code>ATG</code>) oder Stop-Kodons.</li>"
              + "<li><strong>Frameshift / Inframe_Del / Inframe_Ins:</strong> Indels nicht durch 3 teilbar verschieben das Leseraster (<code>Frameshift</code>); Vielfache von 3 bleiben <code>Inframe</code>.</li>"
              + "<li><strong>&#127919; Fokusbereich:</strong> Ein Klick auf <code>&#127919;</code> an einer Region beschr\u00e4nkt Chromatogramme, Minimap, SNP-Matrix, KPIs und Exporte auf diesen Bereich.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "triage",
        icon: "&#127183;",
        title: "Triage, Flags & Exporte",
        subtitle: "2-stufige SNP-Verifizierung, Markierungen & Excel/CSV/HTML",
        cards: [
          {
            title: "2-stufige Schnell-Triage & Best\u00e4tigungsliste",
            tags: "triage swipe bestaetigung excel artefakt",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>&#127183; Schnell-Triage:</strong> Zeigt alle gefilterten Kandidaten-SNPs als Kartenstapel mit intelligent sortierten Spuren (<code>HOM_ALT &rarr; HET &rarr; INDEL &rarr; REF</code>).</li>"
              + "<li><strong>Schnell entscheiden:</strong> <strong>Rechts (&rarr; / D)</strong> f\u00fcr Best\u00e4tigungsliste, <strong>Links (&larr; / A)</strong> f\u00fcr Artefakt, <strong>Z</strong> f\u00fcr R\u00fcckg\u00e4ngig.</li>"
              + "<li><strong>&#9989; Best\u00e4tigungsliste:</strong> Finale Pr\u00fcfung mit Notizen und Export <strong>nur best\u00e4tigter SNPs</strong> als 3-Blatt-Excel oder CSV.</li>"
              + "</ol>"
          },
          {
            title: "&#128681; Lesezeichen / Flags & Exportformate",
            tags: "flag bookmark excel xlsx csv tsv diploid iupac html export",
            body: "<p>Mit <strong>F</strong> oder <code>&#128681; Flag hinzuf\u00fcgen</code> markieren Sie Positionen als Best\u00e4tigt, Pr\u00fcfen, Artefakt oder Notiz. Die Excel-Datei (<code>.xlsx</code>) enth\u00e4lt <code>SNP_Matrix</code>, <code>Variant_Details</code>, <code>Sample_QC</code>, <code>Diploid_Matrix</code>, <code>SNP_Summary</code>, <code>Indel_Summary</code> sowie optional <code>FR_Concordance</code>, <code>Coding_Annotations</code>, <code>Flags</code> und <code>Triage_Review</code>.</p>"
          }
        ]
      },
      {
        id: "studies",
        icon: "&#128218;",
        title: "Studien & Datenschutz",
        subtitle: "Studienbibliothek, Schreibschutz, .ab1proj.json & Zitierung",
        cards: [
          {
            title: "Studienbibliothek & Speichern",
            tags: "startseite speichern studie angeheftet duplizieren ab1proj",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Speichern (<code>Cmd/Ctrl+S</code>):</strong> Sichert Regionen, Fokusbereich, Flags, Triage-Entscheidungen und Filter lokal im Ordner <code>projects/</code>.</li>"
              + "<li><strong>Angehefteter Schutz:</strong> Angeheftete Studien k\u00f6nnen nicht versehentlich \u00fcberschrieben werden &mdash; mit <code>Duplizieren</code> erstellen Sie sofort eine bearbeitbare Kopie.</li>"
              + "<li><strong>Portables Archiv (<code>.ab1proj.json</code>):</strong> Gesamte Studie sichern oder auf einem anderen Rechner importieren.</li>"
              + "<li><strong>Akademische Zitierung:</strong> \u00dcber <strong>&#128214; Zitieren</strong> kopieren Sie BibTeX, APA (7. Aufl.) oder RIS mit einem Klick.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "shortcuts",
        icon: "&#9000;&#65039;",
        title: "Tastenk\u00fcrzel & Glossar",
        subtitle: "Shortcuts, IUPAC-Codes & Bioinformatik-Glossar",
        cards: [
          {
            title: "Tastenk\u00fcrzel",
            tags: "tastatur shortcut taste esc cmd ctrl",
            body: "<table class=\"help-table\"><thead><tr><th>K\u00fcrzel</th><th>Funktion</th></tr></thead><tbody>"
              + "<tr><td><kbd>?</kbd></td><td>Hilfe &amp; Leitfaden \u00f6ffnen</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>S</kbd></td><td>Studie speichern</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>C</kbd></td><td>Markierte Sequenz kopieren</td></tr>"
              + "<tr><td><kbd>&larr;</kbd> / <kbd>&rarr;</kbd></td><td>Vorh./N\u00e4chster SNP (bzw. Artefakt/Best\u00e4tigen in Triage)</td></tr>"
              + "<tr><td><kbd>A</kbd> / <kbd>D</kbd> / <kbd>Z</kbd> / <kbd>&darr;</kbd></td><td>Triage: Artefakt (A), Best\u00e4tigungsliste (D), R\u00fcckg\u00e4ngig (Z), \u00dcberspringen (&darr;)</td></tr>"
              + "<tr><td><kbd>F</kbd></td><td>&#128681; Flag an aktiver Position / Auswahl setzen</td></tr>"
              + "<tr><td><kbd>Esc</kbd></td><td>Modal schlie\u00dfen oder Auswahl aufheben</td></tr>"
              + "</tbody></table>"
          },
          {
            title: "IUPAC-Heterozygotencodes & Glossar",
            tags: "iupac r y s w k m abif phred maf hwe hgvs",
            body: "<table class=\"help-table\"><thead><tr><th>Code</th><th>Allele</th><th>Code</th><th>Allele</th></tr></thead><tbody>"
              + "<tr><td><code>R</code></td><td><strong>A / G</strong></td><td><code>Y</code></td><td><strong>C / T</strong></td></tr>"
              + "<tr><td><code>S</code></td><td><strong>G / C</strong></td><td><code>W</code></td><td><strong>A / T</strong></td></tr>"
              + "<tr><td><code>K</code></td><td><strong>G / T</strong></td><td><code>M</code></td><td><strong>A / C</strong></td></tr>"
              + "</tbody></table>"
              + "<p style=\"margin-top:8px;\"><strong>Phred (Q):</strong> Q20 = 99% Genauigkeit, Q30 = 99.9%. <strong>HGVS:</strong> Kodierende DNA (<code>c.75G&gt;A</code>) und Protein (<code>p.Arg25His</code>, <code>p.Gly25=</code>, <code>p.Glu42*</code>).</p>"
          }
        ]
      }
    ],

    fr: [
      {
        id: "quickstart",
        icon: "&#128640;",
        title: "D\u00e9marrage rapide",
        subtitle: "5 \u00e9tapes des traces .ab1 brutes aux SNP pr\u00eats pour publication",
        cards: [
          {
            title: "Qu'est-ce qu'AB1 SNP Suite ?",
            tags: "presentation introduction ab1 sanger",
            body: "<p><strong>AB1 SNP Suite</strong> est une application bioinformatique sans d\u00e9pendance externe, <strong>100% locale &amp; hors ligne</strong>, qui analyse les chromatogrammes Sanger (<code>.ab1</code> / ABIF), les aligne sur une s\u00e9quence FASTA de r\u00e9f\u00e9rence, d\u00e9tecte les SNP homozygotes, pics doubles h\u00e9t\u00e9rozygotes (IUPAC) et indels, avec comparateur interactif et traduction en acides amin\u00e9s.</p>"
              + "<div class=\"help-callout help-callout-info\"><strong>Confidentialit\u00e9 :</strong> Vos fichiers de s\u00e9quen\u00e7age ne quittent jamais votre ordinateur. Tous les calculs s'ex\u00e9cutent localement.</div>"
          },
          {
            title: "Flux de travail \u00e9tape par \u00e9tape",
            tags: "etapes demarrer importer analyser fasta",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>Cr\u00e9er ou ouvrir une \u00e9tude :</strong> Depuis l'Accueil, cliquez sur <code>+ Nouvelle \u00e9tude</code> (ou essayez <code>Cr\u00e9er une \u00e9tude d\u00e9mo</code>). Chargez une r\u00e9f\u00e9rence <code>.fasta</code> et vos fichiers <code>.ab1</code>.</li>"
              + "<li><strong>V\u00e9rifier le contr\u00f4le qualit\u00e9 (QC) :</strong> Contr\u00f4lez le brin align\u00e9 (<code>+ FWD</code> / <code>- RC</code>), la longueur nettoy\u00e9e, le score Phred moyen et la couverture.</li>"
              + "<li><strong>D\u00e9finir les r\u00e9gions (Exon / Intron / CDS) :</strong> Ajoutez des intervalles Exon/CDS avec cadre de lecture (<code>+1/+2/+3</code>) et brin (<code>+/-</code>) pour la <strong>traduction en acides amin\u00e9s en direct</strong>.</li>"
              + "<li><strong>Valider les chromatogrammes :</strong> Cliquez sur un locus dans la matrice SNP ou utilisez le <strong>Tri rapide (Swipe)</strong> pour constituer votre <strong>Liste confirm\u00e9e</strong>.</li>"
              + "<li><strong>Enregistrer &amp; Exporter :</strong> Enregistrez avec <code>Cmd/Ctrl+S</code> ; exportez en Excel multi-onglets (<code>.xlsx</code>), CSV Diplo\u00efde/IUPAC, figures <strong>SVG/PNG</strong> ou rapport <strong>HTML autonome hors ligne</strong>.</li>"
              + "</ol>"
          },
          {
            title: "Les 3 vues principales",
            tags: "onglets espace travail triage liste confirmee",
            body: "<ul class=\"help-list\">"
              + "<li><strong>&#128202; Espace de travail :</strong> Tableau QC, gestionnaire Exon/CDS, Plage Focus, Matrice SNP, Comparateur de chromatogrammes et panneau Flags.</li>"
              + "<li><strong>&#127183; Tri rapide (Swipe) :</strong> Pr\u00e9sente chaque SNP candidat filtr\u00e9 sous forme de carte : glisser \u00e0 droite pour confirmer, \u00e0 gauche pour \u00e9carter un artefact.</li>"
              + "<li><strong>&#9989; Liste confirm\u00e9e :</strong> Validation finale avec notes et export Excel/CSV contenant <strong>uniquement les vrais SNP confirm\u00e9s</strong>.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "chromatogram",
        icon: "&#128200;",
        title: "Chromatogramme & Vue",
        subtitle: "Contr\u00f4les interactifs, modes de coordonn\u00e9es & outils de s\u00e9lection",
        cards: [
          {
            title: "Contr\u00f4les principaux du chromatogramme",
            tags: "zoom gain y-gain x-zoom empile superpose rc auto-echelle phred minimap",
            body: "<ul class=\"help-list\">"
              + "<li><strong>X-Zoom (0.15x &ndash; 4.0x) :</strong> Conserve une largeur de 100% tout en d\u00e9zoomant jusqu'\u00e0 200+ pb simultan\u00e9ment.</li>"
              + "<li><strong>Y-Gain &amp; Auto-\u00e9chelle Y :</strong> Ajuste la hauteur des pics. <code>Auto-\u00e9chelle Y</code> normalise chaque \u00e9chantillon ind\u00e9pendamment dans la fen\u00eatre visible.</li>"
              + "<li><strong>Empil\u00e9 vs Superpos\u00e9 :</strong> <code>Empil\u00e9</code> affiche une piste par \u00e9chantillon ; <code>Superpos\u00e9</code> combine les signaux sur un axe commun.</li>"
              + "<li><strong>Vue RC (3'&rarr;5') :</strong> Bascule instantan\u00e9ment la vue, la r\u00e9f\u00e9rence et les bases en compl\u00e9mentaire invers\u00e9.</li>"
              + "<li><strong>Pr\u00e9r\u00e9glages pistes (Repr\u00e9sentatif / Variants uniquement / Tous) :</strong> Simplifie les grandes cohortes autour du locus actif.</li>"
              + "<li><strong>Minimap globale :</strong> Affiche la r\u00e9f\u00e9rence compl\u00e8te, les bandes Exon/Intron, les SNP et les Flags pour un saut instantan\u00e9.</li>"
              + "</ul>"
          },
          {
            title: "3 Modes de num\u00e9rotation des coordonn\u00e9es",
            tags: "coordonnees numerotation ref pos own ab1 region pos",
            body: "<ul class=\"help-list\">"
              + "<li><strong>1. Ordre r\u00e9f\u00e9rence (Ref Pos) :</strong> Coordonn\u00e9es 1-bas\u00e9es du FASTA de r\u00e9f\u00e9rence (par d\u00e9faut).</li>"
              + "<li><strong>2. Ordre propre AB1 (Own AB1 Pos) :</strong> Index 1-bas\u00e9 natif de chaque fichier <code>.ab1</code> (identique \u00e0 FinchTV / SnapGene).</li>"
              + "<li><strong>3. Ordre R\u00e9gion / Exon-Intron (Region Pos) :</strong> Num\u00e9rotation relative dans la r\u00e9gion Exon/CDS/Intron active (avec d\u00e9calage <code>N\u00b0 d\u00e9but</code>).</li>"
              + "</ul>"
          },
          {
            title: "S\u00e9lection, Recherche de motif, Inspecteur de pics & PNG/SVG",
            tags: "selection copier fasta motif iupac inspecteur pics png svg",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Glisser pour s\u00e9lectionner :</strong> Affiche longueur, %GC et plage AB1 native ; permet <code>Copier s\u00e9q.</code>, <code>Copier RC</code>, <code>Copier FASTA</code>, <code>Focaliser s\u00e9lection</code> ou <code>Marquer s\u00e9lection</code>.</li>"
              + "<li><strong>Recherche de motif :</strong> Trouve amorces et sites de restriction (IUPAC + brin compl\u00e9mentaire invers\u00e9).</li>"
              + "<li><strong>Inspecteur de pics :</strong> Cliquez sur n'importe quelle base pour voir les intensit\u00e9s A/C/G/T, le ratio secondaire, le Phred et l'effet codon/AA en direct.</li>"
              + "<li><strong>Export PNG / SVG :</strong> Figures vectorielles ou haute r\u00e9solution pr\u00eates pour les manuscrits.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "variants",
        icon: "&#129516;",
        title: "Appel de variants & F/R",
        subtitle: "Seuil Phred, ratio h\u00e9t\u00e9rozygote, concordance F/R & HWE",
        cards: [
          {
            title: "Param\u00e8tres de filtrage en direct",
            tags: "phred ratio pic secondaire mott trim het heterozygote qualite",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Phred min. (d\u00e9faut 20) :</strong> Q20 = 99% de pr\u00e9cision, Q30 = 99.9%. Les bases inf\u00e9rieures sont masqu\u00e9es en <code>LOW_QUAL (N)</code>.</li>"
              + "<li><strong>Ratio pic secondaire min. (d\u00e9faut 0.25) :</strong> Un second pic local &ge;25% du pic principal appelle un <strong>H\u00e9t\u00e9rozygote (IUPAC)</strong> (ex. A+G &rarr; <code>R</code>).</li>"
              + "<li><strong>Nettoyage Mott (d\u00e9faut 0.05) :</strong> Coupe automatiquement les extr\u00e9mit\u00e9s 5' et 3' de faible qualit\u00e9 avant l'alignement.</li>"
              + "</ul>"
          },
          {
            title: "Appariement Sens + Antisens (F/R)",
            tags: "f/r forward reverse concordance double brin paire",
            body: "<p>Les lectures sens et antisens d'un m\u00eame \u00e9chantillon (<code>Sample01_F</code> / <code>Sample01_R</code>, <code>-FWD</code>/<code>-REV</code>, <code>_Forward</code>/<code>_Reverse</code>, <code>_1F</code>/<code>_1R</code>) sont automatiquement appari\u00e9es et align\u00e9es pic \u00e0 pic.</p>"
              + "<ul class=\"help-list\">"
              + "<li><span class=\"fr-pill fr-concordant\">&#10003; F/R</span> <strong>CONCORDANT :</strong> Les deux brins confirment exactement le m\u00eame g\u00e9notype &mdash; confiance maximale.</li>"
              + "<li><span class=\"fr-pill fr-discordant\">&#9888; F/R</span> <strong>DISCORDANT :</strong> D\u00e9saccord entre les deux brins &mdash; inspecter les traces pour \u00e9carter un artefact.</li>"
              + "<li><span class=\"fr-pill fr-single\">1x</span> <strong>Simple brin :</strong> Couvert par un seul brin \u00e0 cette position.</li>"
              + "</ul>"
          },
          {
            title: "S\u00e9gr\u00e9gation, HWE & Homopolym\u00e8res",
            tags: "segregation hwe all_3_genotypes hom_alt het_only suspect_het_excess indel homopolymere poly",
            body: "<ul class=\"help-list\">"
              + "<li><strong>ALL_3_GENOTYPES :</strong> Les 3 g\u00e9notypes mend\u00e9liens (Ref/Ref, Ref/Alt, Alt/Alt) sont observ\u00e9s.</li>"
              + "<li><strong>HOM_ALT_CONFIRMED / FIXED_ALT :</strong> Pr\u00e9sence d'homozygotes alternatifs (Alt/Alt) ou fixation de l'all\u00e8le alternatif.</li>"
              + "<li><strong>HET_ONLY / SUSPECT_HET_EXCESS (HWE) :</strong> Exc\u00e8s d'h\u00e9t\u00e9rozygotes par rapport \u00e0 Hardy-Weinberg (v\u00e9rifier paralogues ou sp\u00e9cificit\u00e9 des amorces).</li>"
              + "<li><strong>Poly-G&times;8 / Indels significatifs :</strong> Signale les homopolym\u00e8res et filtre les indels pr\u00e9sents dans &ge;2 \u00e9chantillons et &ge;5%.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "coding",
        icon: "&#129514;",
        title: "Exon/CDS & Acides amin\u00e9s",
        subtitle: "Cadre de lecture (+1/+2/+3), brin (+/-), traduction & Focus",
        cards: [
          {
            title: "Activer la traduction en acides amin\u00e9s dans votre \u00e9tude",
            tags: "exon cds acide amine codon traduction cadre brin",
            body: "<ol class=\"help-steps\">"
              + "<li>Dans la barre <strong>R\u00e9gions (Exon / Intron / CDS)</strong>, saisissez un nom (<code>Exon 1</code>) et choisissez le type <strong><code>Exon</code></strong> ou <strong><code>CDS</code></strong>.</li>"
              + "<li>Indiquez <strong>D\u00e9but</strong> et <strong>Fin</strong> sur la r\u00e9f\u00e9rence (ou s\u00e9lectionnez sur le chromatogramme puis cliquez sur <code>Depuis s\u00e9lection</code>).</li>"
              + "<li>Choisissez le <strong>Cadre (<code>+1</code>, <code>+2</code>, <code>+3</code>)</strong> et le <strong>Brin (<code>+</code>, <code>-</code>)</strong>, puis cliquez sur <code>+ Ajouter r\u00e9gion</code>.</li>"
              + "<li>La colonne <strong>Codon / AA</strong> de la matrice SNP, l'inspecteur de pics et les cartes Swipe se mettent \u00e0 jour <strong>instantan\u00e9ment</strong>.</li>"
              + "</ol>"
          },
          {
            title: "Comprendre le cadre de lecture (+1 / +2 / +3) & le brin (+/-)",
            tags: "cadre frame +1 +2 +3 brin atg codon phase",
            body: "<p>Utilise le code g\u00e9n\u00e9tique standard (NCBI Table 1). Exemple <code>ATGGCCTAG...</code> :</p>"
              + "<div class=\"help-code-box\">"
              + "<div><strong>Cadre +1 :</strong> <code>ATG</code> | <code>GCC</code> | <code>TAG</code> &rarr; Met - Ala - * (d\u00e8s la base 1)</div>"
              + "<div><strong>Cadre +2 :</strong> A | <code>TGG</code> | <code>CCT</code> | AG &rarr; Trp - Pro (saute 1 base &mdash; phase 1)</div>"
              + "<div><strong>Cadre +3 :</strong> AT | <code>GGC</code> | <code>CTA</code> | G &rarr; Gly - Leu (saute 2 bases &mdash; phase 2)</div>"
              + "</div>"
              + "<p style=\"margin-top:8px;\"><strong>Brin :</strong> S\u00e9lectionnez <code>+</code> si le g\u00e8ne est cod\u00e9 5'&rarr;3' sur votre FASTA de r\u00e9f\u00e9rence, ou <code>-</code> pour le brin antisens (traduit automatiquement en compl\u00e9mentaire invers\u00e9).</p>"
          },
          {
            title: "Classes de cons\u00e9quences & &#127919; Plage Focus",
            tags: "synonymous missense nonsense frameshift start_lost stop_lost inframe intronic focus",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Synonymous (<code>p.Gly25=</code>) :</strong> Mutation silencieuse sans changement d'acide amin\u00e9.</li>"
              + "<li><strong>Missense (<code>p.Arg25His</code>) :</strong> Substitution faux-sens d'un acide amin\u00e9.</li>"
              + "<li><strong>Nonsense (<code>p.Glu42*</code>) :</strong> Apparition d'un codon Stop pr\u00e9matur\u00e9.</li>"
              + "<li><strong>Start_Lost / Stop_Lost :</strong> Perturbation du codon d'initiation (<code>ATG</code>) ou Stop natif.</li>"
              + "<li><strong>Frameshift / Inframe_Del / Inframe_Ins :</strong> D\u00e9calage du cadre de lecture si l'indel n'est pas multiple de 3 ; sinon <code>Inframe</code>.</li>"
              + "<li><strong>&#127919; Plage Focus :</strong> Cliquez sur <code>&#127919;</code> sur une r\u00e9gion pour verrouiller chromatogrammes, minimap, matrice SNP, KPI et exports sur cet intervalle.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "triage",
        icon: "&#127183;",
        title: "Tri, Flags & Exports",
        subtitle: "Validation SNP en 2 \u00e9tapes, marqueurs & exports Excel/CSV/HTML",
        cards: [
          {
            title: "Tri rapide en 2 \u00e9tapes & Liste confirm\u00e9e",
            tags: "triage swipe liste confirmee excel artefact",
            body: "<ol class=\"help-steps\">"
              + "<li><strong>&#127183; Tri rapide :</strong> Encha\u00eene tous les SNP candidats filtr\u00e9s avec pistes tri\u00e9es intelligemment (<code>HOM_ALT &rarr; HET &rarr; INDEL &rarr; REF</code>).</li>"
              + "<li><strong>D\u00e9cider vite :</strong> <strong>Droite (&rarr; / D)</strong> vers Liste confirm\u00e9e, <strong>Gauche (&larr; / A)</strong> Artefact, <strong>Z</strong> Annuler.</li>"
              + "<li><strong>&#9989; Liste confirm\u00e9e :</strong> Ajoutez vos notes et exportez <strong>uniquement vos vrais SNP confirm\u00e9s</strong> en Excel (3 onglets) ou CSV.</li>"
              + "</ol>"
          },
          {
            title: "&#128681; Marqueurs (Flags) & Formats d'export",
            tags: "flag marqueur excel xlsx csv tsv diploide iupac html export",
            body: "<p>Appuyez sur <strong>F</strong> ou <code>&#128681; Ajouter Flag</code> pour annoter un locus (Confirm\u00e9, \u00c0 v\u00e9rifier, Artefact, Note). Le classeur Excel (<code>.xlsx</code>) inclut <code>SNP_Matrix</code>, <code>Variant_Details</code>, <code>Sample_QC</code>, <code>Diploid_Matrix</code>, <code>SNP_Summary</code>, <code>Indel_Summary</code>, plus en option <code>FR_Concordance</code>, <code>Coding_Annotations</code>, <code>Flags</code> et <code>Triage_Review</code>.</p>"
          }
        ]
      },
      {
        id: "studies",
        icon: "&#128218;",
        title: "\u00c9tudes & Confidentialit\u00e9",
        subtitle: "Biblioth\u00e8que locale, protection \u00e9pingl\u00e9e, .ab1proj.json & citation",
        cards: [
          {
            title: "Biblioth\u00e8que persistante & Enregistrement",
            tags: "accueil enregistrer etude epinglee dupliquer ab1proj citation",
            body: "<ul class=\"help-list\">"
              + "<li><strong>Enregistrer (<code>Cmd/Ctrl+S</code>) :</strong> Sauvegarde vos r\u00e9gions, Plage Focus, Flags, d\u00e9cisions de tri et filtres dans le dossier local <code>projects/</code>.</li>"
              + "<li><strong>Protection \u00c9pingl\u00e9e :</strong> Une \u00e9tude \u00e9pingl\u00e9e ne peut pas \u00eatre \u00e9cras\u00e9e par erreur &mdash; cliquez sur <code>Dupliquer</code> pour cr\u00e9er une copie modifiable.</li>"
              + "<li><strong>Archive portable (<code>.ab1proj.json</code>) :</strong> Sauvegardez ou transf\u00e9rez une \u00e9tude compl\u00e8te vers un autre ordinateur.</li>"
              + "<li><strong>Citation acad\u00e9mique :</strong> Cliquez sur <strong>&#128214; Citer</strong> pour copier les r\u00e9f\u00e9rences BibTeX, APA (7e \u00e9d.) ou RIS en un clic.</li>"
              + "</ul>"
          }
        ]
      },
      {
        id: "shortcuts",
        icon: "&#9000;&#65039;",
        title: "Raccourcis & Glossaire",
        subtitle: "Raccourcis clavier, codes IUPAC & glossaire bioinformatique",
        cards: [
          {
            title: "Raccourcis clavier",
            tags: "clavier raccourci touche esc cmd ctrl",
            body: "<table class=\"help-table\"><thead><tr><th>Raccourci</th><th>Action</th></tr></thead><tbody>"
              + "<tr><td><kbd>?</kbd></td><td>Ouvrir ce Guide d'aide interactif</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>S</kbd></td><td>Enregistrer l'\u00e9tude</td></tr>"
              + "<tr><td><kbd>Cmd/Ctrl</kbd> + <kbd>C</kbd></td><td>Copier la s\u00e9quence s\u00e9lectionn\u00e9e</td></tr>"
              + "<tr><td><kbd>&larr;</kbd> / <kbd>&rarr;</kbd></td><td>SNP pr\u00e9c./suiv. (ou \u00c9carter/Confirmer en mode Tri)</td></tr>"
              + "<tr><td><kbd>A</kbd> / <kbd>D</kbd> / <kbd>Z</kbd> / <kbd>&darr;</kbd></td><td>Tri : Artefact (A), Liste confirm\u00e9e (D), Annuler (Z), Passer (&darr;)</td></tr>"
              + "<tr><td><kbd>F</kbd></td><td>Ajouter un &#128681; Flag sur la position / s\u00e9lection active</td></tr>"
              + "<tr><td><kbd>Esc</kbd></td><td>Fermer la fen\u00eatre ou effacer la s\u00e9lection</td></tr>"
              + "</tbody></table>"
          },
          {
            title: "Codes IUPAC h\u00e9t\u00e9rozygotes & Glossaire",
            tags: "iupac r y s w k m abif phred maf hwe hgvs",
            body: "<table class=\"help-table\"><thead><tr><th>Code</th><th>All\u00e8les</th><th>Code</th><th>All\u00e8les</th></tr></thead><tbody>"
              + "<tr><td><code>R</code></td><td><strong>A / G</strong></td><td><code>Y</code></td><td><strong>C / T</strong></td></tr>"
              + "<tr><td><code>S</code></td><td><strong>G / C</strong></td><td><code>W</code></td><td><strong>A / T</strong></td></tr>"
              + "<tr><td><code>K</code></td><td><strong>G / T</strong></td><td><code>M</code></td><td><strong>A / C</strong></td></tr>"
              + "</tbody></table>"
              + "<p style=\"margin-top:8px;\"><strong>Phred (Q) :</strong> Q20 = 99% de pr\u00e9cision, Q30 = 99.9%. <strong>HGVS :</strong> ADN codant (<code>c.75G&gt;A</code>) et prot\u00e9ine (<code>p.Arg25His</code>, <code>p.Gly25=</code>, <code>p.Glu42*</code>).</p>"
          }
        ]
      }
    ]
  };

  function getSections(lang) {
    var code = (lang === "tr" || lang === "de" || lang === "fr" || lang === "en") ? lang : _lang();
    return HELP_SECTIONS[code] || HELP_SECTIONS.en;
  }

  function _stripHtml(html) {
    return String(html || "").replace(/<[^>]+>/g, " ").toLowerCase();
  }

  function renderHelpContent() {
    if (typeof document === "undefined") return;
    var navEl = document.getElementById("helpSidebarNav");
    var bodyEl = document.getElementById("helpContentPane");
    var countEl = document.getElementById("helpSearchStatus");
    if (!navEl || !bodyEl) return;

    var lang = _lang();
    var sections = getSections(lang);
    var q = String(searchQuery || "").trim().toLowerCase();

    var navHtml = "";
    for (var i = 0; i < sections.length; i++) {
      var s = sections[i];
      var isAct = !q && s.id === activeTab;
      navHtml += '<button type="button" class="help-nav-btn' + (isAct ? " active" : "") + '" data-help-tab="' + _esc(s.id) + '">'
        + '<span class="help-nav-icon">' + s.icon + '</span>'
        + '<span>' + _esc(s.title) + '</span>'
        + '</button>';
    }
    navEl.innerHTML = navHtml;

    var navBtns = navEl.querySelectorAll("[data-help-tab]");
    for (var b = 0; b < navBtns.length; b++) {
      navBtns[b].onclick = function (ev) {
        var tabId = ev.currentTarget.getAttribute("data-help-tab");
        if (tabId) {
          activeTab = tabId;
          searchQuery = "";
          var inp = document.getElementById("helpSearchInput");
          if (inp) inp.value = "";
          renderHelpContent();
          if (bodyEl) bodyEl.scrollTop = 0;
        }
      };
    }

    var cardsHtml = "";
    if (q) {
      var matchCount = 0;
      for (var si = 0; si < sections.length; si++) {
        var sec = sections[si];
        for (var ci = 0; ci < sec.cards.length; ci++) {
          var card = sec.cards[ci];
          var hay = (sec.title + " " + card.title + " " + (card.tags || "") + " " + _stripHtml(card.body)).toLowerCase();
          if (hay.indexOf(q) >= 0) {
            matchCount++;
            cardsHtml += '<article class="help-card">'
              + '<div class="help-card-kicker">' + sec.icon + ' ' + _esc(sec.title) + '</div>'
              + '<h3>' + _esc(card.title) + '</h3>'
              + '<div class="help-card-body">' + card.body + '</div>'
              + '</article>';
          }
        }
      }
      if (countEl) {
        if (lang === "tr") {
          countEl.textContent = matchCount + " konu bulundu";
        } else if (lang === "de") {
          countEl.textContent = matchCount + (matchCount === 1 ? " Thema gefunden" : " Themen gefunden");
        } else if (lang === "fr") {
          countEl.textContent = matchCount + (matchCount === 1 ? " sujet trouv\u00e9" : " sujets trouv\u00e9s");
        } else {
          countEl.textContent = matchCount + (matchCount === 1 ? " topic found" : " topics found");
        }
      }
      if (matchCount === 0) {
        var emptyMsg = lang === "tr"
          ? "Araman\u0131zla e\u015fle\u015fen bir yard\u0131m konusu bulunamad\u0131. Farkl\u0131 bir anahtar kelime deneyin (\"frame\", \"phred\", \"F/R\", \"HWE\", \"swipe\")."
          : (lang === "de"
            ? "Keine passenden Hilfethemen gefunden. Versuchen Sie Begriffe wie \"Frame\", \"Phred\", \"F/R\", \"HWE\" oder \"Swipe\"."
            : (lang === "fr"
              ? "Aucun sujet d'aide correspondant. Essayez des mots-cl\u00e9s comme \"cadre\", \"phred\", \"F/R\", \"HWE\" ou \"swipe\"."
              : "No matching help topics found. Try keywords like \"frame\", \"phred\", \"F/R\", \"HWE\", or \"swipe\"."));
        cardsHtml = '<div class="help-empty">' + _esc(emptyMsg) + '</div>';
      }
    } else {
      if (countEl) countEl.textContent = "";
      var chosen = sections[0];
      for (var k = 0; k < sections.length; k++) {
        if (sections[k].id === activeTab) {
          chosen = sections[k];
          break;
        }
      }
      cardsHtml += '<div class="help-section-head">'
        + '<h3>' + chosen.icon + ' ' + _esc(chosen.title) + '</h3>'
        + '<p>' + _esc(chosen.subtitle) + '</p>'
        + '</div>';
      for (var c = 0; c < chosen.cards.length; c++) {
        var cd = chosen.cards[c];
        cardsHtml += '<article class="help-card">'
          + '<h4>' + cd.title + '</h4>'
          + '<div class="help-card-body">' + cd.body + '</div>'
          + '</article>';
      }
    }

    bodyEl.innerHTML = cardsHtml;
  }

  function openHelpModal(tabId) {
    if (tabId) {
      var secs = getSections();
      for (var i = 0; i < secs.length; i++) {
        if (secs[i].id === tabId) {
          activeTab = tabId;
          break;
        }
      }
      searchQuery = "";
      if (typeof document !== "undefined") {
        var inp = document.getElementById("helpSearchInput");
        if (inp) inp.value = "";
      }
    }
    renderHelpContent();
    if (typeof document !== "undefined") {
      var modal = document.getElementById("helpModal");
      if (modal && modal.classList) modal.classList.remove("hidden");
      var pane = document.getElementById("helpContentPane");
      if (pane) pane.scrollTop = 0;
    }
  }

  function closeHelpModal() {
    if (typeof document !== "undefined") {
      var modal = document.getElementById("helpModal");
      if (modal && modal.classList) modal.classList.add("hidden");
    }
  }

  function setSearchQuery(q) {
    searchQuery = String(q || "");
    renderHelpContent();
  }

  function wireHelpUi() {
    if (typeof document === "undefined") return;
    var modal = document.getElementById("helpModal");
    var closeBtn = document.getElementById("closeHelpModalBtn");
    var searchInp = document.getElementById("helpSearchInput");

    var openBtnIds = ["helpBtn", "homeHelpBtn", "homeFooterHelpBtn", "reportFooterHelpBtn"];
    for (var i = 0; i < openBtnIds.length; i++) {
      var b = document.getElementById(openBtnIds[i]);
      if (b) {
        b.onclick = function () { openHelpModal(); };
      }
    }

    // Contextual `?` buttons placed beside key feature sections
    var ctxBtns = document.querySelectorAll("[data-help-open]");
    for (var c = 0; c < ctxBtns.length; c++) {
      ctxBtns[c].onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var target = ev.currentTarget.getAttribute("data-help-open") || "quickstart";
        openHelpModal(target);
      };
    }

    if (closeBtn) closeBtn.onclick = closeHelpModal;
    if (modal) {
      modal.onclick = function (ev) {
        if (ev && ev.target === modal) closeHelpModal();
      };
    }
    if (searchInp) {
      searchInp.oninput = function () {
        searchQuery = searchInp.value || "";
        renderHelpContent();
      };
    }

    // `?` shortcut opens Help modal when not typing in an input/textarea/select
    if (typeof document.addEventListener === "function") {
      document.addEventListener("keydown", function (ev) {
        if (!ev) return;
        if (ev.key === "Escape") {
          if (modal && modal.classList && !modal.classList.contains("hidden")) {
            closeHelpModal();
          }
          return;
        }
        if (ev.key === "?" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          var tgt = ev.target;
          var tag = tgt && tgt.tagName ? String(tgt.tagName).toUpperCase() : "";
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (tgt && tgt.isContentEditable)) {
            return;
          }
          ev.preventDefault();
          openHelpModal();
        }
      });
    }

    renderHelpContent();
  }

  var api = {
    getSections: getSections,
    getActiveTab: function () { return activeTab; },
    renderHelpContent: renderHelpContent,
    openHelpModal: openHelpModal,
    closeHelpModal: closeHelpModal,
    setSearchQuery: setSearchQuery,
    wireHelpUi: wireHelpUi
  };

  if (typeof window !== "undefined") {
    window.AB1_HELP = api;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.AB1_HELP = api;
  }
})();
