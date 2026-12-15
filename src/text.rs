//! Wording shared by messages

/// `a`, `a and b`, or `a, b and c`
pub fn list(names: &[impl AsRef<str>]) -> String {
    let names: Vec<&str> = names.iter().map(AsRef::as_ref).collect();
    match names.as_slice() {
        [] => String::new(),
        [one] => (*one).to_string(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// `'a'`, `'a' and 'b'`, or `'a', 'b' and 'c'`
pub fn quoted_list(names: &[impl AsRef<str>]) -> String {
    let quoted: Vec<String> = names.iter().map(|n| format!("'{}'", n.as_ref())).collect();
    list(&quoted)
}

/// `one` if there's one of something, or `many` if there are any other number, such as
/// `plural(n, "is", "are")`
pub fn plural<'a>(n: usize, one: &'a str, many: &'a str) -> &'a str {
    if n == 1 {
        one
    } else {
        many
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_listed_as_they_would_be_said() {
        let none: [&str; 0] = [];
        assert_eq!(list(&none), "");
        assert_eq!(list(&["a"]), "a");
        assert_eq!(list(&["a", "b"]), "a and b");
        assert_eq!(list(&["a", "b", "c"]), "a, b and c");
        assert_eq!(quoted_list(&none), "");
        assert_eq!(quoted_list(&["a"]), "'a'");
        assert_eq!(quoted_list(&["a", "b", "c"]), "'a', 'b' and 'c'");
    }

    #[test]
    fn one_or_many() {
        assert_eq!(plural(1, "is", "are"), "is");
        assert_eq!(plural(2, "is", "are"), "are");
        assert_eq!(plural(0, "is", "are"), "are");
    }
}
