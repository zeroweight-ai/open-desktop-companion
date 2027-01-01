//! Reads float32 arrays from an uncompressed .npz file, which is all we ship.
use crate::Result;
use std::collections::HashMap;

pub type Arrays = HashMap<String, Vec<f32>>;

pub fn read(bytes: &[u8]) -> Result<Arrays> {
    let u16_at = |at: usize| -> Result<usize> {
        let b = bytes.get(at..at + 2).ok_or("short npz")?;
        Ok(u16::from_le_bytes([b[0], b[1]]) as usize)
    };
    let u32_at = |at: usize| -> Result<usize> {
        let b = bytes.get(at..at + 4).ok_or("short npz")?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
    };
    // The central directory at the end has the sizes. Local headers may not.
    let end = bytes
        .windows(4)
        .rposition(|w| w == b"PK\x05\x06")
        .ok_or("not an npz file")?;
    let mut at = u32_at(end + 16)?;
    let mut arrays = Arrays::new();
    for _ in 0..u16_at(end + 10)? {
        if bytes.get(at..at + 4) != Some(b"PK\x01\x02") {
            return Err("bad npz directory".into());
        }
        if u16_at(at + 10)? != 0 {
            return Err("compressed npz".into());
        }
        let (size, name_len) = (u32_at(at + 20)?, u16_at(at + 28)?);
        let (skip, local) = (u16_at(at + 30)? + u16_at(at + 32)?, u32_at(at + 42)?);
        let name = bytes.get(at + 46..at + 46 + name_len).ok_or("short npz")?;
        let name = String::from_utf8_lossy(name);
        let start = local + 30 + u16_at(local + 26)? + u16_at(local + 28)?;
        let data = bytes.get(start..start + size).ok_or("short npz")?;
        arrays.insert(name.trim_end_matches(".npy").to_string(), array(data)?);
        at += 46 + name_len + skip;
    }
    Ok(arrays)
}

fn array(data: &[u8]) -> Result<Vec<f32>> {
    if data.get(..6) != Some(b"\x93NUMPY") || data.len() < 12 {
        return Err("not an npy array".into());
    }
    let (start, len) = if data[6] == 1 {
        (10, u16::from_le_bytes([data[8], data[9]]) as usize)
    } else {
        (12, u32::from_le_bytes([data[8], data[9], data[10], data[11]]) as usize)
    };
    let header = data.get(start..start + len).ok_or("short npy")?;
    let header = String::from_utf8_lossy(header);
    if !header.contains("'<f4'") || header.contains("'fortran_order': True") {
        return Err("expected float32 arrays".into());
    }
    Ok(floats(&data[start + len..]))
}

pub fn floats(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        .collect()
}
