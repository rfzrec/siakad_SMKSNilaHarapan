-- Canonical school identity and public-facing SPMB terminology.
UPDATE school_branding
SET school_name='SMK SWASTA NILA HARAPAN',
    short_name='SMK SWASTA NILA HARAPAN',
    tagline='Sekolah Menengah Kejuruan'
WHERE id=1;

UPDATE school_profiles
SET title=REPLACE(title, 'SMK SWASTA NILA HARAPAN TIK SUNGGAL', 'SMK SWASTA NILA HARAPAN'),
    content=REPLACE(REPLACE(content, 'SMK SWASTA NILA HARAPAN TIK SUNGGAL', 'SMK SWASTA NILA HARAPAN'), 'PPDB', 'SPMB')
WHERE title LIKE '%SMK SWASTA NILA HARAPAN TIK SUNGGAL%'
   OR content LIKE '%SMK SWASTA NILA HARAPAN TIK SUNGGAL%'
   OR content LIKE '%PPDB%';
