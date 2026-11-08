// Console MCP server for paperRock workspaces (stdio). See `app_lib::mcp`.
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    std::process::exit(app_lib::mcp::run_cli(&args));
}
