# Helpers for the rtl branch scripts, sourced by scripts/rtl-pr, rtl-reviewed and rtl-update
# (doc/process/issue-workflow.md §5, "Showing the generated SV"). Most take a git directory as their
# first argument, usually sv-examples/, and print their result. They need git, and gh for PRs and
# reviews.
#
# tssv-noc has a file of the same name; keep the two in step. tssv-noc's also records the TSSV
# commit each rtl/main commit was generated with, and chooses the TSSV a PR is checked with.

# The pathspec of the generated DUT files: everything under a dut/ folder
RTL_DUT=':(glob)**/dut/**'

# rtl_issue_of <branch>: the issue a branch named <type>/<N>-<slug> is for, or nothing
rtl_issue_of() { sed -n 's#^[^/]*/\([0-9]\+\)-.*#\1#p' <<<"$1"; }

# rtl_base <git dir> <repo> <base branch>: the rtl branch that a PR into <base branch> compares
# its DUT RTL with, and the PRs below it in its stack that the choice skips. It walks down the
# stack from <base branch>, from each branch to the base of that branch's open PR, and takes the
# rtl/<P> of the first branch whose issue has one on origin, or rtl/main when the walk reaches
# main. Prints that rtl branch, then a line for each branch skipped, from the top down: "<PR>
# <branch>", or "- <branch>" when the branch has no open PR (or the walk comes back to it), which
# ends the walk at rtl/main. <git dir> needs origin's rtl branches fetched. scripts/test-rtl-base
# tests it, through scripts/rtl-pr and scripts/rtl-reviewed.
rtl_base() {
  local dir=$1 repo=$2 b=$3 p out pr next seen=" " skipped=""
  while [ "$b" != main ]; do
    p=$(rtl_issue_of "$b")
    if [ -n "$p" ] && git -C "$dir" rev-parse -q --verify "origin/rtl/$p" >/dev/null; then
      printf 'rtl/%s\n%s' "$p" "$skipped"
      return 0
    fi
    out=""
    case "$seen" in
      *" $b "*) ;;
      *) out=$(gh pr list --repo "$repo" --head "$b" --state open --json number,baseRefName \
                 --jq '.[0] | select(. != null) | "\(.number) \(.baseRefName)"') || return 2 ;;
    esac
    seen="$seen$b "
    read -r pr next <<<"$out"
    skipped="$skipped${pr:--} $b"$'\n'
    [ -n "$pr" ] || break
    b=$next
  done
  printf 'rtl/main\n%s' "$skipped"
}

# rtl_check <repo> <PR> <check name>: the state of that check on the PR's head: SUCCESS, or
# another conclusion such as FAILURE, from its newest run; PENDING while a run hasn't finished;
# MISSING when it has no run
rtl_check() {
  gh pr view "$2" --repo "$1" --json statusCheckRollup --jq "[.statusCheckRollup[] | select(.name == \"$3\")]
    | if length == 0 then \"MISSING\" elif any(.status != \"COMPLETED\") then \"PENDING\"
      else sort_by(.startedAt) | last | .conclusion end"
}

# rtl_provenance <git dir> <ref>: the main commit that <ref> was generated from, from the
# Generated-from: trailer of the newest commit that has one. A merge made by hand has none, so the
# commit it merged answers.
rtl_provenance() {
  git -C "$1" log --format='%(trailers:key=Generated-from,valueonly,separator=%x2C)' "$2" \
    | awk 'NF == 1 { print; exit }'
}

# rtl_tree <worktree>: the tree that `git add -A` would commit there, built in a scratch index so
# the worktree's own index stays as it is
rtl_tree() {
  local idx
  idx=$(mktemp -u "${TMPDIR:-/tmp}/rtl-index.XXXXXX")
  GIT_INDEX_FILE=$idx git -C "$1" read-tree HEAD
  GIT_INDEX_FILE=$idx git -C "$1" add -A
  GIT_INDEX_FILE=$idx git -C "$1" write-tree
  rm -f "$idx"
}

# rtl_fingerprint <git dir> <base ref> <commit>: the fingerprint of <commit>'s own change
rtl_fingerprint() {
  "$(dirname "${BASH_SOURCE[0]}")/rtl-own-change" --dir "$1" --base "$2" "$3"
}

# rtl_reviews <repo> <PR>: each reviewer's latest deciding review, "<login> <state> <commit>" per
# line. A dismissed approval counts as DISMISSED; comments don't count.
rtl_reviews() {
  gh api "repos/$1/pulls/$2/reviews" --paginate \
    --jq '.[] | select(.state == "APPROVED" or .state == "CHANGES_REQUESTED" or .state == "DISMISSED")
          | "\(.user.login) \(.state) \(.commit_id)"' \
    | awk '{ last[$1] = $0 } END { for (u in last) print last[u] }' | sort
}

# rtl_approval <git dir> <base ref> <repo> <PR> <head commit>: whether the RTL PR's approval holds
# for <head commit>. Prints one line saying why. Exit 0: someone's approval holds, because they
# approved a commit with the head's fingerprint, and no one's latest review asks for changes.
# Exit 1 otherwise.
rtl_approval() {
  local dir=$1 base=$2 repo=$3 pr=$4 head=$5 fp who state at held="" stale="" asked=""
  fp=$(rtl_fingerprint "$dir" "$base" "$head")
  while read -r who state at; do
    [ -n "$who" ] || continue
    case "$state" in
      CHANGES_REQUESTED) asked="$asked $who" ;;
      APPROVED)
        if git -C "$dir" cat-file -e "$at^{commit}" 2>/dev/null \
           && [ "$(rtl_fingerprint "$dir" "$base" "$at")" = "$fp" ]; then
          held="$held $who@$(git -C "$dir" rev-parse --short "$at")"
        else
          stale="$stale $who@${at:0:7}"
        fi ;;
    esac
  done < <(rtl_reviews "$repo" "$pr")
  if [ -n "$asked" ]; then
    echo "changes requested by${asked}"
    return 1
  fi
  if [ -n "$held" ]; then
    echo "approved by${held}, and the RTL PR's own change is still what was approved"
    return 0
  fi
  if [ -n "$stale" ]; then
    echo "approved by${stale}, but the RTL PR's own change has changed since: it needs a new approval"
  else
    echo "not approved"
  fi
  return 1
}
