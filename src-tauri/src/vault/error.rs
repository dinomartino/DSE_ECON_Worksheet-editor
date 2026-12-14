//! The error codes of § 9. Every implementation reports the same code for the same input.

use std::fmt;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum VaultError {
    Truncated,
    BadMagic,
    BadVersion,
    NewerVersion,
    BadHeader,
    BadRecord,
    WrongKind,
    WrongVault,
    WrongObject,
    OldGeneration,
    UnknownGeneration,
    TooLarge,
    EmptyLastChunk,
    CommitMismatch,
    AuthFailed,
    BadLength,
    BadPadding,
    BadPasswordText,
    WeakKdfSettings,
    KdfSettingsOutOfRange,
    WrongPassword,
    BadCodeFormat,
    NoncanonicalCode,
    BadCodeCheck,
    WrongCode,
    BadKey,
    IndexBad,
    IndexBadEntry,
    IndexNewerFormat,
    IndexGenerationMismatch,
    IndexServerRevisionMismatch,
    IndexRollback,
    IndexFork,
    IndexChainBreak,
    IndexOwnCommitMissing,
    IndexForeignWriter,
    IndexDeviceRegression,
    PairBadPoint,
    PairCommitMismatch,
    PairBadCodeFormat,
    PairWrongCode,
    PairNoSession,
    PairExpired,
    PairBadBundle,
    /// Not a § 9 code: the operating system's random source failed, or memory for Argon2id
    /// could not be reserved. Never the result of anything the server sent.
    System,
}

impl VaultError {
    /// The spec's code, as the vectors write it.
    pub fn code(self) -> &'static str {
        use VaultError::*;
        match self {
            Truncated => "truncated",
            BadMagic => "bad_magic",
            BadVersion => "bad_version",
            NewerVersion => "newer_version",
            BadHeader => "bad_header",
            BadRecord => "bad_record",
            WrongKind => "wrong_kind",
            WrongVault => "wrong_vault",
            WrongObject => "wrong_object",
            OldGeneration => "old_generation",
            UnknownGeneration => "unknown_generation",
            TooLarge => "too_large",
            EmptyLastChunk => "empty_last_chunk",
            CommitMismatch => "commit_mismatch",
            AuthFailed => "auth_failed",
            BadLength => "bad_length",
            BadPadding => "bad_padding",
            BadPasswordText => "bad_password_text",
            WeakKdfSettings => "weak_kdf_settings",
            KdfSettingsOutOfRange => "kdf_settings_out_of_range",
            WrongPassword => "wrong_password",
            BadCodeFormat => "bad_code_format",
            NoncanonicalCode => "noncanonical_code",
            BadCodeCheck => "bad_code_check",
            WrongCode => "wrong_code",
            BadKey => "bad_key",
            IndexBad => "index_bad",
            IndexBadEntry => "index_bad_entry",
            IndexNewerFormat => "index_newer_format",
            IndexGenerationMismatch => "index_generation_mismatch",
            IndexServerRevisionMismatch => "index_server_revision_mismatch",
            IndexRollback => "index_rollback",
            IndexFork => "index_fork",
            IndexChainBreak => "index_chain_break",
            IndexOwnCommitMissing => "index_own_commit_missing",
            IndexForeignWriter => "index_foreign_writer",
            IndexDeviceRegression => "index_device_regression",
            PairBadPoint => "pair_bad_point",
            PairCommitMismatch => "pair_commit_mismatch",
            PairBadCodeFormat => "pair_bad_code_format",
            PairWrongCode => "pair_wrong_code",
            PairNoSession => "pair_no_session",
            PairExpired => "pair_expired",
            PairBadBundle => "pair_bad_bundle",
            System => "system",
        }
    }

    /// The failures § 2.4 counts (3 in one sync run stop the run, phase 4).
    pub fn counts_as_failed_decryption(self) -> bool {
        matches!(self, VaultError::AuthFailed | VaultError::CommitMismatch)
    }
}

impl fmt::Display for VaultError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code())
    }
}

impl std::error::Error for VaultError {}
