// Evita que se abra una consola extra en Windows en builds de producción.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    cognisphere_bot_lib::run()
}
