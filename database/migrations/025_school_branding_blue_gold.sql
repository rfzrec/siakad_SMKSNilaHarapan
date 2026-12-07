-- Official school identity and blue-gold visual system.
UPDATE school_branding
SET school_name='SMK SWASTA NILA HARAPAN TIK SUNGGAL',
    short_name='SMK SWASTA NILA HARAPAN',
    primary_color='#1D5FA7',
    secondary_color='#102D52',
    logo_path='/assets/logo-sekolah.jpeg',
    favicon_path='/assets/logo-sekolah.jpeg'
WHERE id=1;

UPDATE school_profiles
SET title=REPLACE(title,'SMKS Nila Harapan TIK Sunggal','SMK SWASTA NILA HARAPAN TIK SUNGGAL'),
    content=REPLACE(content,'SMKS Nila Harapan TIK Sunggal','SMK SWASTA NILA HARAPAN TIK SUNGGAL')
WHERE title LIKE '%SMKS Nila Harapan TIK Sunggal%' OR content LIKE '%SMKS Nila Harapan TIK Sunggal%';
