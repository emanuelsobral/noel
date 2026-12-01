use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const MAX_RSRC_BYTES: usize = 8 * 1024 * 1024;
const MAX_SECTIONS: usize = 96;

/// Extracted Windows PE `VS_VERSION_INFO` string table fields (`StringFileInfo`).
/// Read in 100% safe Rust without invoking external processes or Win32 FFI.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PeVersionInfo {
    pub company_name: Option<String>,
    pub product_name: Option<String>,
    pub file_description: Option<String>,
    pub product_version: Option<String>,
    pub file_version: Option<String>,
}

/// Reads Windows PE `StringFileInfo` metadata from an executable's `.rsrc` section.
/// Returns `None` if the file is not a valid PE binary or has no `VS_VERSION_INFO` resource.
pub fn read_pe_version_info(path: &Path) -> Option<PeVersionInfo> {
    let mut file = File::open(path).ok()?;
    let mut dos = [0u8; 64];
    file.read_exact(&mut dos).ok()?;
    if &dos[0..2] != b"MZ" {
        return None;
    }

    let pe_offset = u32::from_le_bytes([dos[60], dos[61], dos[62], dos[63]]) as u64;
    file.seek(SeekFrom::Start(pe_offset)).ok()?;

    let mut coff = [0u8; 24];
    file.read_exact(&mut coff).ok()?;
    if &coff[0..4] != b"PE\0\0" {
        return None;
    }

    let num_sections = usize::from(u16::from_le_bytes([coff[6], coff[7]])).min(MAX_SECTIONS);
    let opt_header_size = u64::from(u16::from_le_bytes([coff[20], coff[21]]));

    let sections_offset = pe_offset.checked_add(24)?.checked_add(opt_header_size)?;
    file.seek(SeekFrom::Start(sections_offset)).ok()?;

    let mut rsrc_location: Option<(u64, usize)> = None;
    for _ in 0..num_sections {
        let mut sh = [0u8; 40];
        file.read_exact(&mut sh).ok()?;
        if sh[0..5] == *b".rsrc" {
            let raw_size = u32::from_le_bytes([sh[16], sh[17], sh[18], sh[19]]) as usize;
            let raw_ptr = u32::from_le_bytes([sh[20], sh[21], sh[22], sh[23]]) as u64;
            if raw_size > 0 {
                rsrc_location = Some((raw_ptr, raw_size.min(MAX_RSRC_BYTES)));
                break;
            }
        }
    }

    let (rsrc_ptr, rsrc_len) = rsrc_location?;
    file.seek(SeekFrom::Start(rsrc_ptr)).ok()?;
    let mut rsrc = vec![0u8; rsrc_len];
    let n = file.read(&mut rsrc).ok()?;
    rsrc.truncate(n);

    parse_vs_version_info_from_bytes(&rsrc)
}

/// Parses `VS_VERSION_INFO` / `StringFileInfo` key-value pairs from a PE `.rsrc` buffer.
pub fn parse_vs_version_info_from_bytes(buf: &[u8]) -> Option<PeVersionInfo> {
    let marker = utf16le_nul("VS_VERSION_INFO");
    let marker_pos = find_subslice(buf, &marker)?;
    if marker_pos < 6 {
        return None;
    }

    let vs_start = marker_pos - 6;
    let vs_len = read_u16(buf, vs_start)? as usize;
    if vs_len < 32 {
        return None;
    }
    let vs_end = vs_start.saturating_add(vs_len).min(buf.len());
    let vs_slice = &buf[vs_start..vs_end];

    let sfi_marker = utf16le_nul("StringFileInfo");
    let sfi_key_pos = find_subslice(vs_slice, &sfi_marker)?;
    if sfi_key_pos < 6 {
        return None;
    }

    let sfi_start = sfi_key_pos - 6;
    let sfi_len = read_u16(vs_slice, sfi_start)? as usize;
    let sfi_end = sfi_start.saturating_add(sfi_len).min(vs_slice.len());

    let mut cursor = align4(sfi_key_pos + sfi_marker.len());
    let mut pairs = HashMap::new();

    // Walk StringTable children inside StringFileInfo
    while cursor + 6 <= sfi_end {
        let table_len = read_u16(vs_slice, cursor)? as usize;
        if table_len < 6 {
            break;
        }
        let table_end = cursor.saturating_add(table_len).min(sfi_end);
        let Some((_lang_cp, after_table_key)) = read_utf16le_z(vs_slice, cursor + 6, table_end)
        else {
            break;
        };

        let mut str_pos = align4(after_table_key);
        while str_pos + 6 <= table_end {
            let entry_len = read_u16(vs_slice, str_pos)? as usize;
            let val_len_words = read_u16(vs_slice, str_pos + 2)? as usize;
            let val_type = read_u16(vs_slice, str_pos + 4)?;
            if entry_len < 6 {
                break;
            }
            let entry_end = str_pos.saturating_add(entry_len).min(table_end);

            if let Some((key, after_key)) = read_utf16le_z(vs_slice, str_pos + 6, entry_end)
                && val_type == 1
                && val_len_words > 0
            {
                let val_start = align4(after_key);
                let val_bytes_end = val_start
                    .saturating_add(val_len_words.saturating_mul(2))
                    .min(entry_end);
                if val_start < val_bytes_end {
                    let value = decode_utf16le_slice(&vs_slice[val_start..val_bytes_end]);
                    let trimmed = value.trim().to_string();
                    if !key.is_empty() && !trimmed.is_empty() {
                        pairs.entry(key).or_insert(trimmed);
                    }
                }
            }

            let next_pos = align4(str_pos.saturating_add(entry_len));
            if next_pos <= str_pos {
                break;
            }
            str_pos = next_pos;
        }

        let next_table = align4(cursor.saturating_add(table_len));
        if next_table <= cursor {
            break;
        }
        cursor = next_table;
    }

    if pairs.is_empty() {
        return None;
    }

    Some(PeVersionInfo {
        company_name: pairs.remove("CompanyName"),
        product_name: pairs.remove("ProductName"),
        file_description: pairs.remove("FileDescription"),
        product_version: pairs.remove("ProductVersion"),
        file_version: pairs.remove("FileVersion"),
    })
}

fn align4(offset: usize) -> usize {
    (offset + 3) & !3
}

fn read_u16(buf: &[u8], offset: usize) -> Option<u16> {
    let slice = buf.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn utf16le_nul(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity((s.len() + 1) * 2);
    for unit in s.encode_utf16() {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out.extend_from_slice(&[0, 0]);
    out
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn read_utf16le_z(buf: &[u8], start: usize, end: usize) -> Option<(String, usize)> {
    let mut units = Vec::new();
    let mut pos = start;
    while pos + 2 <= end {
        let u = u16::from_le_bytes([buf[pos], buf[pos + 1]]);
        pos += 2;
        if u == 0 {
            return Some((String::from_utf16_lossy(&units), pos));
        }
        units.push(u);
    }
    None
}

fn decode_utf16le_slice(bytes: &[u8]) -> String {
    let mut units = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.as_chunks::<2>().0 {
        let u = u16::from_le_bytes(*chunk);
        if u == 0 {
            break;
        }
        units.push(u);
    }
    String::from_utf16_lossy(&units)
}

#[cfg(test)]
pub(crate) mod test_helpers {
    use super::utf16le_nul;

    fn pad4(v: &mut Vec<u8>) {
        while !v.len().is_multiple_of(4) {
            v.push(0);
        }
    }

    fn build_string_entry(key: &str, value: &str) -> Vec<u8> {
        let key_bytes = utf16le_nul(key);
        let val_bytes = utf16le_nul(value);
        let val_words = (val_bytes.len() / 2) as u16;
        let mut entry = Vec::new();
        entry.extend_from_slice(&[0u8; 6]); // placeholder header
        entry.extend_from_slice(&key_bytes);
        pad4(&mut entry);
        entry.extend_from_slice(&val_bytes);
        let len = entry.len() as u16;
        entry[0..2].copy_from_slice(&len.to_le_bytes());
        entry[2..4].copy_from_slice(&val_words.to_le_bytes());
        entry[4..6].copy_from_slice(&1u16.to_le_bytes());
        entry
    }

    /// Builds a minimal valid PE32+ executable with a `.rsrc` section containing `VS_VERSION_INFO`.
    pub fn build_synthetic_pe_with_version_info(entries: &[(&str, &str)]) -> Vec<u8> {
        let mut table = Vec::new();
        table.extend_from_slice(&[0u8; 6]);
        table.extend_from_slice(&utf16le_nul("040904b0"));
        pad4(&mut table);
        for &(k, v) in entries {
            table.extend_from_slice(&build_string_entry(k, v));
            pad4(&mut table);
        }
        let table_len = table.len() as u16;
        table[0..2].copy_from_slice(&table_len.to_le_bytes());

        let mut sfi = Vec::new();
        sfi.extend_from_slice(&[0u8; 6]);
        sfi.extend_from_slice(&utf16le_nul("StringFileInfo"));
        pad4(&mut sfi);
        sfi.extend_from_slice(&table);
        let sfi_len = sfi.len() as u16;
        sfi[0..2].copy_from_slice(&sfi_len.to_le_bytes());

        let mut vs = Vec::new();
        vs.extend_from_slice(&[0u8; 6]);
        vs.extend_from_slice(&utf16le_nul("VS_VERSION_INFO"));
        pad4(&mut vs);
        vs.extend_from_slice(&[0u8; 52]); // VS_FIXEDFILEINFO placeholder
        pad4(&mut vs);
        vs.extend_from_slice(&sfi);
        let vs_len = vs.len() as u16;
        vs[0..2].copy_from_slice(&vs_len.to_le_bytes());
        vs[2..4].copy_from_slice(&52u16.to_le_bytes());

        let mut pe = vec![0u8; 0x200];
        pe[0..2].copy_from_slice(b"MZ");
        pe[60..64].copy_from_slice(&0x80u32.to_le_bytes()); // e_lfanew = 0x80
        pe[0x80..0x84].copy_from_slice(b"PE\0\0");
        pe[0x86..0x88].copy_from_slice(&1u16.to_le_bytes()); // 1 section
        pe[0x94..0x96].copy_from_slice(&0u16.to_le_bytes()); // opt header size = 0

        let sec_off = 0x80 + 24;
        pe[sec_off..sec_off + 5].copy_from_slice(b".rsrc");
        let raw_size = vs.len() as u32;
        let raw_ptr = 0x200u32;
        pe[sec_off + 16..sec_off + 20].copy_from_slice(&raw_size.to_le_bytes());
        pe[sec_off + 20..sec_off + 24].copy_from_slice(&raw_ptr.to_le_bytes());

        pe.extend_from_slice(&vs);
        pe
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::test_helpers::build_synthetic_pe_with_version_info;
    use super::*;

    #[test]
    fn parses_synthetic_pe_version_info_fields() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let exe = tmp.path().join("Launcher.exe");
        let bytes = build_synthetic_pe_with_version_info(&[
            ("CompanyName", "Rockstar Games"),
            ("ProductName", "Rockstar Games Launcher"),
            ("FileDescription", "Rockstar Games Launcher"),
            ("ProductVersion", "1.0.106.2879"),
        ]);
        std::fs::write(&exe, bytes)?;

        let info = read_pe_version_info(&exe).ok_or("expected PeVersionInfo")?;
        assert_eq!(info.company_name.as_deref(), Some("Rockstar Games"));
        assert_eq!(
            info.product_name.as_deref(),
            Some("Rockstar Games Launcher")
        );
        assert_eq!(
            info.file_description.as_deref(),
            Some("Rockstar Games Launcher")
        );
        assert_eq!(info.product_version.as_deref(), Some("1.0.106.2879"));
        Ok(())
    }

    #[test]
    fn rejects_non_pe_files_cleanly() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let fake = tmp.path().join("Launcher.exe");
        std::fs::write(&fake, b"not a windows executable")?;
        assert!(read_pe_version_info(&fake).is_none());
        Ok(())
    }
}
