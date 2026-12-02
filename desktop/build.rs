use std::{env, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=sofa-on.ico");
    println!("cargo:rerun-if-changed=sofa-on.rc");
    println!("cargo:rerun-if-env-changed=RC");

    let resource =
        PathBuf::from(env::var_os("OUT_DIR").expect("Cargo output directory")).join("sofa-on.res");
    let compiler = env::var_os("RC").unwrap_or_else(|| "rc.exe".into());
    let status = Command::new(compiler)
        .args(["/nologo", "/fo"])
        .arg(&resource)
        .arg("sofa-on.rc")
        .status()
        .expect("Use o terminal de desenvolvimento do Windows SDK ou defina RC.");
    assert!(
        status.success(),
        "Não foi possível compilar o ícone do Sofá On."
    );
    println!("cargo:rustc-link-arg={}", resource.display());
}
