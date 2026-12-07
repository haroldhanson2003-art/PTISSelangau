/* ========================================================================
   PTIS · Skema modul & medan
   Satu sumber kebenaran untuk borang, jadual, carian dan eksport CSV.
   ========================================================================== */
(function () {
  'use strict';

  const STATUS_TONE = {
    "Selesai": "ok",
    "Disahkan": "ok",
    "Layak": "ok",
    "Baik": "ok",
    "Aktif": "ok",
    "Aktif / Pelaksanaan": "info",
    "Dihantar": "info",
    "Dalam Semakan": "info",
    "Disemak": "info",
    "Dirancang": "info",
    "Sedang Berjalan": "warn",
    "Dalam Tindakan": "warn",
    "Perlu Penyelenggaraan": "warn",
    "Cuti": "warn",
    "Calon": "neutral",
    "Draf": "neutral",
    "Ditutup": "neutral",
    "Tamat": "danger",
    "Ditangguhkan": "danger",
    "Tidak Layak": "danger",
    "Rosak": "danger",
    "Dilupuskan": "danger",
    "Tidak Aktif": "danger"
  };

  const MODULES = {
    pergerakan: {
      key: "pergerakan",
      sheet: "Pergerakan",
      title: "mod.pergerakan.title",
      navTitle: "mod.pergerakan.navTitle",
      short: "mod.pergerakan.short",
      description: "mod.pergerakan.description",
      icon: "route",
      tone: "blue",
      noun: "pergerakan",
      dateKey: "tarikh",
      filterKey: "status",
      searchKeys: ["sekolah", "daerah", "anggota", "jenisPergerakan", "lokasi", "tujuan"],
      listCols: ["tarikh", "sekolah", "jenisPergerakan", "anggota", "status"],
      fields: [
        { key: "tarikh", label: "field.pergerakan.tarikh.label", type: "date", required: true },
        { key: "masa", label: "field.pergerakan.masa.label", type: "time" },
        { key: "sekolah", label: "field.pergerakan.sekolah.label", type: "text", required: true, placeholder: "field.pergerakan.sekolah.placeholder", list: "schools" },
        { key: "kodSekolah", label: "field.pergerakan.kodSekolah.label", type: "text", placeholder: "field.pergerakan.kodSekolah.placeholder", list: "schoolCodes", readonly: true },
        { key: "daerah", label: "field.pergerakan.daerah.label", type: "text", required: true, placeholder: "field.pergerakan.daerah.placeholder" },
        { key: "jenisPergerakan", label: "field.pergerakan.jenisPergerakan.label", type: "select", required: true, options: ["field.pergerakan.jenisPergerakan.option.0", "field.pergerakan.jenisPergerakan.option.1", "field.pergerakan.jenisPergerakan.option.2", "field.pergerakan.jenisPergerakan.option.3", "field.pergerakan.jenisPergerakan.option.4", "field.pergerakan.jenisPergerakan.option.5", "field.pergerakan.jenisPergerakan.option.6"] },
        { key: "anggota", label: "field.pergerakan.anggota.label", type: "text", required: true, placeholder: "field.pergerakan.anggota.placeholder" },
        { key: "lokasi", label: "field.pergerakan.lokasi.label", type: "text", placeholder: "field.pergerakan.lokasi.placeholder" },
        { key: "tujuan", label: "field.pergerakan.tujuan.label", type: "textarea", placeholder: "field.pergerakan.tujuan.placeholder", wide: true },
        { key: "status", label: "field.pergerakan.status.label", type: "select", required: true, options: ["field.pergerakan.status.option.0", "field.pergerakan.status.option.1", "field.pergerakan.status.option.2", "field.pergerakan.status.option.3"] },
        { key: "catatan", label: "field.pergerakan.catatan.label", type: "textarea", wide: true },
        { key: "lampiran", label: "field.pergerakan.lampiran.label", type: "file", wide: true, accept: ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.gif" }
      ]
    },
    kunjungBantu: {
      key: "kunjungBantu",
      sheet: "KunjungBantu",
      title: "mod.kunjungBantu.title",
      navTitle: "mod.kunjungBantu.navTitle",
      short: "mod.kunjungBantu.short",
      description: "mod.kunjungBantu.description",
      icon: "clipboard",
      tone: "teal",
      noun: "mod.kunjungBantu.noun",
      dateKey: "tarikh",
      filterKey: "status",
      searchKeys: ["sekolah", "kodSekolah", "daerah", "anggota", "pengetua", "dapatan", "tujuan"],
      listCols: ["tarikh", "sekolah", "daerah", "anggota", "status"],
      fields: [
        { key: "tarikh", label: "field.kunjungBantu.tarikh.label", type: "date", required: true },
        { key: "sekolah", label: "field.kunjungBantu.sekolah.label", type: "text", required: true, placeholder: "field.kunjungBantu.sekolah.placeholder", list: "schools" },
        { key: "kodSekolah", label: "field.pergerakan.kodSekolah.label", type: "text", placeholder: "field.pergerakan.kodSekolah.placeholder", list: "schoolCodes", readonly: true },
        { key: "daerah", label: "field.kunjungBantu.daerah.label", type: "text", required: true },
        { key: "pengetua", label: "field.kunjungBantu.pengetua.label", type: "text" },
        { key: "anggota", label: "field.kunjungBantu.anggota.label", type: "text", required: true },
        { key: "tujuan", label: "field.kunjungBantu.tujuan.label", type: "textarea", wide: true },
        { key: "dapatan", label: "field.kunjungBantu.dapatan.label", type: "textarea", required: true, wide: true },
        { key: "cadangan", label: "field.kunjungBantu.cadangan.label", type: "textarea", wide: true },
        { key: "status", label: "field.kunjungBantu.status.label", type: "select", required: true, options: ["field.kunjungBantu.status.option.0", "field.kunjungBantu.status.option.1", "field.kunjungBantu.status.option.2", "field.kunjungBantu.status.option.3"] },
        { key: "lampiran", label: "field.kunjungBantu.lampiran.label", type: "file", wide: true, accept: ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.gif" }
      ]
    },
    scst: {
      key: "scst",
      sheet: "",
      db: false,
      title: "mod.scst.title",
      navTitle: "mod.scst.navTitle",
      short: "mod.scst.short",
      description: "mod.scst.description",
      icon: "award",
      tone: "gold",
      noun: "pautan SCST",
      searchKeys: ["namaSekolah", "kodSekolah"],
      fields: []
    },
    peralatan: {
      key: "peralatan",
      sheet: "Peralatan",
      title: "mod.peralatan.title",
      navTitle: "mod.peralatan.navTitle",
      short: "mod.peralatan.short",
      description: "mod.peralatan.description",
      icon: "device",
      tone: "indigo",
      noun: "peralatan",
      filterKey: "keadaan",
      searchKeys: ["sekolah", "kodSekolah", "jenisPeralatan", "jenama", "model", "noSiri", "lokasi", "fasa", "bilangan", "vendor"],
      listCols: ["jenisPeralatan", "jenama", "model", "noSiri", "lokasi", "fasa", "keadaan"],
      fields: [
        { key: "sekolah", label: "field.peralatan.sekolah.label", type: "text", required: true, placeholder: "field.peralatan.sekolah.placeholder", list: "schools" },
        { key: "kodSekolah", label: "field.peralatan.kodSekolah.label", type: "text", placeholder: "field.peralatan.kodSekolah.placeholder", list: "schoolCodes", readonly: true },
        { key: "daerah", label: "field.peralatan.daerah.label", type: "text" },
        { key: "fasa", label: "field.peralatan.fasa.label", type: "select", required: true, options: ["field.peralatan.fasa.option.0", "field.peralatan.fasa.option.1", "field.peralatan.fasa.option.2", "field.peralatan.fasa.option.3", "field.peralatan.fasa.option.4", "field.peralatan.fasa.option.5", "field.peralatan.fasa.option.6", "field.peralatan.fasa.option.7", "field.peralatan.fasa.option.8", "field.peralatan.fasa.option.9"] },
        { key: "jenisPeralatan", label: "field.peralatan.jenisPeralatan.label", type: "select", required: true, options: ["field.peralatan.jenisPeralatan.option.0", "field.peralatan.jenisPeralatan.option.1", "field.peralatan.jenisPeralatan.option.2", "field.peralatan.jenisPeralatan.option.3", "field.peralatan.jenisPeralatan.option.4", "field.peralatan.jenisPeralatan.option.5", "field.peralatan.jenisPeralatan.option.6"] },
        { key: "jenama", label: "field.peralatan.jenama.label", type: "text", placeholder: "field.peralatan.jenama.placeholder" },
        { key: "model", label: "field.peralatan.model.label", type: "text" },
        { key: "bilangan", label: "field.peralatan.bilangan.label", type: "number", required: true, placeholder: "field.peralatan.bilangan.placeholder", min: 1 },
        { key: "noSiri", label: "field.peralatan.noSiri.label", type: "text" },
        { key: "tarikhPerolehan", label: "field.peralatan.tarikhPerolehan.label", type: "date" },
        { key: "keadaan", label: "field.peralatan.keadaan.label", type: "select", required: true, options: ["field.peralatan.keadaan.option.0", "field.peralatan.keadaan.option.1", "field.peralatan.keadaan.option.2", "field.peralatan.keadaan.option.3"] },
        { key: "lokasi", label: "field.peralatan.lokasi.label", type: "text", placeholder: "field.peralatan.lokasi.placeholder" },
        { key: "vendor", label: "field.peralatan.vendor.label", type: "text", placeholder: "field.peralatan.vendor.placeholder" },
        { key: "catatan", label: "field.peralatan.catatan.label", type: "textarea", wide: true }
      ]
    },
    kontrak: {
      key: "kontrak",
      sheet: "Kontrak",
      title: "mod.kontrak.title",
      navTitle: "mod.kontrak.navTitle",
      short: "mod.kontrak.short",
      description: "mod.kontrak.description",
      icon: "clipboard",
      tone: "teal",
      noun: "kontrak ICT",
      filterKey: "status",
      searchKeys: ["kategori", "fasa", "vendor", "contractNo", "scope", "coverage", "status"],
      listCols: ["fasa", "vendor", "start", "end", "status"],
      fields: [
        { key: "kategori", label: "field.kontrak.kategori.label", type: "select", required: true, options: ["field.kontrak.kategori.option.0", "field.kontrak.kategori.option.1", "field.kontrak.kategori.option.2", "field.kontrak.kategori.option.3"] },
        { key: "fasa", label: "field.kontrak.fasa.label", type: "text", required: true, placeholder: "field.kontrak.fasa.placeholder" },
        { key: "scope", label: "field.kontrak.scope.label", type: "text", placeholder: "field.kontrak.scope.placeholder" },
        { key: "vendor", label: "field.kontrak.vendor.label", type: "text", required: true, placeholder: "field.kontrak.vendor.placeholder" },
        { key: "contractNo", label: "field.kontrak.contractNo.label", type: "text", placeholder: "field.kontrak.contractNo.placeholder" },
        { key: "start", label: "field.kontrak.start.label", type: "text", placeholder: "field.kontrak.start.placeholder" },
        { key: "end", label: "field.kontrak.end.label", type: "text", placeholder: "field.kontrak.end.placeholder" },
        { key: "duration", label: "field.kontrak.duration.label", type: "number", placeholder: "field.kontrak.duration.placeholder", min: 1 },
        { key: "status", label: "field.kontrak.status.label", type: "select", required: true, options: ["field.kontrak.status.option.0", "field.kontrak.status.option.1", "field.kontrak.status.option.2"] },
        { key: "coverage", label: "field.kontrak.coverage.label", type: "textarea", wide: true },
        { key: "lampiran", label: "field.kontrak.lampiran.label", type: "file", wide: true, accept: ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.gif" }
      ]
    },
    organisasi: {
      key: "organisasi",
      sheet: "Organisasi",
      title: "mod.organisasi.title",
      navTitle: "mod.organisasi.navTitle",
      short: "mod.organisasi.short",
      description: "mod.organisasi.description",
      icon: "users",
      tone: "violet",
      noun: "ahli organisasi",
      filterKey: "jawatan",
      searchKeys: ["nama", "jawatan", "sekolah", "kodSekolah", "daerah", "emel"],
      listCols: ["nama", "jawatan", "sekolah", "daerah", "noTelefon"],
      view: "org",
      fields: [
        { key: "nama", label: "field.organisasi.nama.label", type: "text", required: true },
        { key: "jawatan", label: "field.organisasi.jawatan.label", type: "select", required: true, options: ["field.organisasi.jawatan.option.0", "field.organisasi.jawatan.option.1", "field.organisasi.jawatan.option.2", "field.organisasi.jawatan.option.3", "field.organisasi.jawatan.option.4", "field.organisasi.jawatan.option.5", "field.organisasi.jawatan.option.6"] },
        { key: "sekolah", label: "field.organisasi.sekolah.label", type: "text", required: true, placeholder: "field.organisasi.sekolah.placeholder", list: "schools" },
        { key: "kodSekolah", label: "field.pergerakan.kodSekolah.label", type: "text", placeholder: "field.pergerakan.kodSekolah.placeholder", list: "schoolCodes", readonly: true },
        { key: "daerah", label: "field.organisasi.daerah.label", type: "text" },
        { key: "noTelefon", label: "field.organisasi.noTelefon.label", type: "tel", placeholder: "field.organisasi.noTelefon.placeholder" },
        { key: "emel", label: "field.organisasi.emel.label", type: "email", placeholder: "field.organisasi.emel.placeholder" },
        { key: "urutan", label: "field.organisasi.urutan.label", type: "number", placeholder: "field.organisasi.urutan.placeholder", min: 1 },
        { key: "catatan", label: "field.organisasi.catatan.label", type: "textarea", wide: true }
      ]
    },
    pasukan: {
      key: "pasukan",
      sheet: "Pasukan",
      title: "mod.pasukan.title",
      navTitle: "mod.pasukan.navTitle",
      short: "mod.pasukan.short",
      description: "mod.pasukan.description",
      icon: "info",
      tone: "rose",
      noun: "anggota pasukan",
      filterKey: "status",
      searchKeys: ["nama", "sekolah", "daerah", "jawatan", "emel", "noTelefon"],
      listCols: ["nama", "jawatan", "sekolah", "noTelefon", "status"],
      note: "mod.pasukan.note",
      fields: [
        { key: "nama", label: "field.pasukan.nama.label", type: "text", required: true },
        { key: "noKadPengenalan", label: "field.pasukan.noKadPengenalan.label", type: "text", placeholder: "field.pasukan.noKadPengenalan.placeholder", personal: true },
        { key: "jawatan", label: "field.pasukan.jawatan.label", type: "select", required: true, options: ["field.pasukan.jawatan.option.0", "field.pasukan.jawatan.option.1", "field.pasukan.jawatan.option.2", "field.pasukan.jawatan.option.3", "field.pasukan.jawatan.option.4"] },
        { key: "bidang", label: "field.pasukan.bidang.label", type: "text", placeholder: "field.pasukan.bidang.placeholder" },
        { key: "sekolah", label: "field.pasukan.sekolah.label", type: "text", required: true, placeholder: "field.pasukan.sekolah.placeholder", list: "schools" },
        { key: "kodSekolah", label: "field.pasukan.kodSekolah.label", type: "text", placeholder: "field.pasukan.kodSekolah.placeholder", list: "schoolCodes", readonly: true },
        { key: "daerah", label: "field.pasukan.daerah.label", type: "text", required: true },
        { key: "noTelefon", label: "field.pasukan.noTelefon.label", type: "tel", personal: true },
        { key: "emel", label: "field.pasukan.emel.label", type: "email", personal: true },
        { key: "alamat", label: "field.pasukan.alamat.label", type: "textarea", wide: true, personal: true },
        { key: "tarikhLantikan", label: "field.pasukan.tarikhLantikan.label", type: "date" },
        { key: "status", label: "field.pasukan.status.label", type: "select", required: true, options: ["field.pasukan.status.option.0", "field.pasukan.status.option.1", "field.pasukan.status.option.2"] },
        { key: "catatan", label: "field.pasukan.catatan.label", type: "textarea", wide: true }
      ]
    },
  };

  const ORG_ORDER = ["Pengerusi", "Timbalan Pengerusi", "Setiausaha", "Penolong Setiausaha", "Bendahari", "Ahli Jawatankuasa", "Ahli"];
  const MODULE_ORDER = ["pergerakan", "kunjungBantu", "scst", "peralatan", "kontrak", "organisasi", "pasukan"];


  window.STATUS_TONE = STATUS_TONE;
  window.MODULES = MODULES;
  window.MODULE_ORDER = MODULE_ORDER;
  window.ORG_ORDER = ORG_ORDER;
})();
