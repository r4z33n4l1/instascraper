#!/usr/bin/env python3
"""InstaTracker Snapshot Tool - CLI Interface."""

import asyncio
import sys
from pathlib import Path
from datetime import datetime

import click
from rich.console import Console
from rich.table import Table
from rich.progress import Progress, SpinnerColumn, TextColumn, BarColumn
from rich.panel import Panel
from rich.text import Text

from .config import Config
from .session import SessionManager
from .instagram import InstagramClient, detect_changes, AuthenticationError
from .storage import SnapshotStorage

console = Console()


def run_async(coro):
    """Helper to run async functions."""
    return asyncio.get_event_loop().run_until_complete(coro)


@click.group()
@click.option("--headless/--no-headless", default=False, help="Run browser in headless mode")
@click.pass_context
def cli(ctx, headless):
    """InstaTracker Snapshot Tool - Track Instagram followers and following changes."""
    ctx.ensure_object(dict)
    config = Config()
    config.headless = headless
    ctx.obj["config"] = config


@cli.command()
@click.pass_context
def login(ctx):
    """Login to Instagram interactively."""
    config = ctx.obj["config"]

    console.print(Panel.fit(
        "[bold cyan]Instagram Login[/bold cyan]\n\n"
        "A browser window will open for you to log in.\n"
        "This tool will save your session for future use.",
        border_style="cyan"
    ))

    async def do_login():
        async with SessionManager(config) as session:
            def status_callback(msg):
                console.print(f"  [dim]{msg}[/dim]")

            success = await session.login_interactive(callback=status_callback)

            if success:
                console.print("\n[bold green]Login successful![/bold green]")
                console.print(f"Session saved to: {config.session_file}")
            else:
                console.print("\n[bold red]Login failed or timed out.[/bold red]")
                console.print("Please try again.")
                sys.exit(1)

    run_async(do_login())


@cli.command()
@click.pass_context
def logout(ctx):
    """Clear saved Instagram session."""
    config = ctx.obj["config"]

    if config.session_file.exists():
        config.session_file.unlink()
        console.print("[green]Session cleared successfully.[/green]")
    else:
        console.print("[yellow]No saved session found.[/yellow]")


@cli.command()
@click.pass_context
def status(ctx):
    """Check login status and show summary."""
    config = ctx.obj["config"]
    storage = SnapshotStorage(config)

    # Check session
    has_session = config.session_file.exists()

    console.print(Panel.fit(
        "[bold]InstaTracker Status[/bold]",
        border_style="blue"
    ))

    console.print(f"\n[bold]Session:[/bold] {'[green]Saved[/green]' if has_session else '[red]Not logged in[/red]'}")
    console.print(f"[bold]Data directory:[/bold] {config.data_dir}")

    # Show summary if we have data
    summary = storage.get_summary()

    if summary["total_snapshots"] > 0:
        console.print(f"\n[bold]Snapshots:[/bold] {summary['total_snapshots']}")
        console.print(f"[bold]Latest snapshot:[/bold] {summary['latest_date']}")
        console.print(f"[bold]Current followers:[/bold] {summary['current_followers']}")
        console.print(f"[bold]Current following:[/bold] {summary['current_following']}")

        console.print(f"\n[bold]Historical changes:[/bold]")
        console.print(f"  [green]+{summary['total_gained_followers']}[/green] gained followers")
        console.print(f"  [red]-{summary['total_lost_followers']}[/red] lost followers")
        console.print(f"  [blue]+{summary['total_started_following']}[/blue] started following")
        console.print(f"  [yellow]-{summary['total_stopped_following']}[/yellow] stopped following")
    else:
        console.print("\n[dim]No snapshots yet. Run 'snapshot' to take your first one.[/dim]")


@cli.command()
@click.option("--compare/--no-compare", default=True, help="Compare with previous snapshot")
@click.pass_context
def snapshot(ctx, compare):
    """Take a new snapshot of followers and following."""
    config = ctx.obj["config"]
    storage = SnapshotStorage(config)

    if not config.session_file.exists():
        console.print("[red]Not logged in. Run 'instatracker login' first.[/red]")
        sys.exit(1)

    console.print(Panel.fit(
        "[bold cyan]Taking Snapshot[/bold cyan]",
        border_style="cyan"
    ))

    async def do_snapshot():
        async with SessionManager(config) as session:
            # Verify session is still valid
            console.print("\n[dim]Verifying session...[/dim]")

            is_logged_in = await session.is_logged_in()
            if not is_logged_in:
                console.print("[red]Session expired. Please run 'instatracker login' again.[/red]")
                sys.exit(1)

            console.print("[green]Session valid![/green]\n")

            client = InstagramClient(session, config)

            # Progress tracking
            with Progress(
                SpinnerColumn(),
                TextColumn("[progress.description]{task.description}"),
                BarColumn(),
                TextColumn("{task.fields[status]}"),
                console=console,
            ) as progress:
                task = progress.add_task("Fetching data...", status="Starting...", total=None)

                def progress_callback(stage, count, page):
                    if stage == "followers":
                        progress.update(task, description="Fetching followers", status=f"{count} fetched (page {page})")
                    elif stage == "following":
                        progress.update(task, description="Fetching following", status=f"{count} fetched (page {page})")

                try:
                    snap = await client.take_snapshot(progress_callback)
                    progress.update(task, description="Complete!", status="Done")
                except AuthenticationError as e:
                    console.print(f"\n[red]Authentication error: {e}[/red]")
                    console.print("Please run 'instatracker login' again.")
                    sys.exit(1)
                except Exception as e:
                    console.print(f"\n[red]Error taking snapshot: {e}[/red]")
                    sys.exit(1)

            # Save snapshot
            path = storage.save_snapshot(snap)
            console.print(f"\n[green]Snapshot saved![/green]")
            console.print(f"  Followers: {snap.follower_count}")
            console.print(f"  Following: {snap.following_count}")
            console.print(f"  File: {path}")

            # Compare with previous if requested
            if compare:
                previous = storage.get_previous_snapshot()
                if previous:
                    changes = detect_changes(previous, snap)

                    if changes.has_changes:
                        storage.save_changes(changes)

                        console.print("\n[bold]Changes detected:[/bold]")

                        if changes.gained_followers:
                            console.print(f"\n[green]New followers (+{len(changes.gained_followers)}):[/green]")
                            for user in changes.gained_followers[:10]:
                                console.print(f"  + {user['username']}")
                            if len(changes.gained_followers) > 10:
                                console.print(f"  ... and {len(changes.gained_followers) - 10} more")

                        if changes.lost_followers:
                            console.print(f"\n[red]Lost followers (-{len(changes.lost_followers)}):[/red]")
                            for user in changes.lost_followers[:10]:
                                console.print(f"  - {user['username']}")
                            if len(changes.lost_followers) > 10:
                                console.print(f"  ... and {len(changes.lost_followers) - 10} more")

                        if changes.started_following:
                            console.print(f"\n[blue]Started following (+{len(changes.started_following)}):[/blue]")
                            for user in changes.started_following[:10]:
                                console.print(f"  + {user['username']}")
                            if len(changes.started_following) > 10:
                                console.print(f"  ... and {len(changes.started_following) - 10} more")

                        if changes.stopped_following:
                            console.print(f"\n[yellow]Stopped following (-{len(changes.stopped_following)}):[/yellow]")
                            for user in changes.stopped_following[:10]:
                                console.print(f"  - {user['username']}")
                            if len(changes.stopped_following) > 10:
                                console.print(f"  ... and {len(changes.stopped_following) - 10} more")
                    else:
                        console.print("\n[dim]No changes since last snapshot.[/dim]")
                else:
                    console.print("\n[dim]First snapshot - nothing to compare with.[/dim]")

    run_async(do_snapshot())


@cli.command()
@click.option("--limit", "-n", default=20, help="Number of items to show")
@click.pass_context
def history(ctx, limit):
    """Show recent changes history."""
    config = ctx.obj["config"]
    storage = SnapshotStorage(config)

    changes = storage.load_all_changes()

    console.print(Panel.fit(
        "[bold]Change History[/bold]",
        border_style="blue"
    ))

    # Combine and sort all changes by timestamp
    all_items = []
    for follower in changes["gained_followers"]:
        all_items.append(("gained", follower))
    for follower in changes["lost_followers"]:
        all_items.append(("lost", follower))
    for following in changes["started_following"]:
        all_items.append(("started", following))
    for following in changes["stopped_following"]:
        all_items.append(("stopped", following))

    all_items.sort(key=lambda x: x[1].get("detectedAt", 0), reverse=True)

    if not all_items:
        console.print("\n[dim]No changes recorded yet.[/dim]")
        return

    table = Table(show_header=True, header_style="bold")
    table.add_column("Type", width=12)
    table.add_column("Username", width=20)
    table.add_column("Name", width=20)
    table.add_column("Date", width=20)

    for change_type, item in all_items[:limit]:
        type_styles = {
            "gained": "[green]+follower[/green]",
            "lost": "[red]-follower[/red]",
            "started": "[blue]+following[/blue]",
            "stopped": "[yellow]-following[/yellow]",
        }

        date_str = ""
        if item.get("detectedAt"):
            date_str = datetime.fromtimestamp(item["detectedAt"] / 1000).strftime("%Y-%m-%d %H:%M")

        table.add_row(
            type_styles.get(change_type, change_type),
            item.get("username", ""),
            item.get("fullName", "")[:20],
            date_str,
        )

    console.print(table)

    if len(all_items) > limit:
        console.print(f"\n[dim]Showing {limit} of {len(all_items)} changes. Use --limit to see more.[/dim]")


@cli.command()
@click.pass_context
def snapshots(ctx):
    """List all saved snapshots."""
    config = ctx.obj["config"]
    storage = SnapshotStorage(config)

    timestamps = storage.list_snapshots()

    console.print(Panel.fit(
        "[bold]Saved Snapshots[/bold]",
        border_style="blue"
    ))

    if not timestamps:
        console.print("\n[dim]No snapshots saved yet.[/dim]")
        return

    table = Table(show_header=True, header_style="bold")
    table.add_column("#", width=4)
    table.add_column("Date", width=20)
    table.add_column("Followers", width=12)
    table.add_column("Following", width=12)

    for i, ts in enumerate(timestamps[:20], 1):
        snap = storage.load_snapshot(ts)
        if snap:
            date_str = datetime.fromtimestamp(ts / 1000).strftime("%Y-%m-%d %H:%M")
            table.add_row(
                str(i),
                date_str,
                str(snap.follower_count),
                str(snap.following_count),
            )

    console.print(table)


@cli.command()
@click.argument("output", type=click.Path())
@click.option("--type", "-t", "data_type", default="changes",
              type=click.Choice(["changes", "snapshot"]),
              help="Type of data to export")
@click.pass_context
def export(ctx, output, data_type):
    """Export data to CSV file."""
    config = ctx.obj["config"]
    storage = SnapshotStorage(config)

    output_path = Path(output)

    try:
        storage.export_to_csv(output_path, data_type)
        console.print(f"[green]Exported {data_type} to {output_path}[/green]")
    except ValueError as e:
        console.print(f"[red]Error: {e}[/red]")
        sys.exit(1)


@cli.command()
@click.pass_context
def config_show(ctx):
    """Show current configuration."""
    config = ctx.obj["config"]

    console.print(Panel.fit(
        "[bold]Configuration[/bold]",
        border_style="blue"
    ))

    console.print(f"\n[bold]Data directory:[/bold] {config.data_dir}")
    console.print(f"[bold]Session file:[/bold] {config.session_file}")
    console.print(f"[bold]Snapshots directory:[/bold] {config.snapshots_dir}")
    console.print(f"[bold]Max snapshots:[/bold] {config.max_snapshots}")
    console.print(f"[bold]Request delay:[/bold] {config.request_delay}s")
    console.print(f"[bold]Browser timeout:[/bold] {config.browser_timeout}ms")
    console.print(f"[bold]Headless mode:[/bold] {config.headless}")


def main():
    """Main entry point."""
    cli(obj={})


if __name__ == "__main__":
    main()
