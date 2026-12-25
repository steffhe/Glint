// Reads GitHub with the read-only token the Worker keeps, for the GitHub view and for notifications.
// Only this fixed question can be asked. A token that lacks a permission leaves its part empty.
const question = `{
  viewer {
    login
    contributionsCollection { contributionCalendar { weeks { contributionDays { date contributionCount contributionLevel } } } }
    repositories(first: 6, isArchived: false, orderBy: { field: PUSHED_AT, direction: DESC },
      ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) { nodes { nameWithOwner } }
  }
  reviews: search(type: ISSUE, first: 4, query: "is:pr is:open archived:false review-requested:@me sort:updated-desc") { nodes { ...pull } }
  mine: search(type: ISSUE, first: 4, query: "is:pr is:open archived:false author:@me sort:updated-desc") { nodes { ...pull } }
}
fragment pull on PullRequest { title url isDraft reviewDecision repository { name } }`;

// Your contributions, builds and pull requests.
export async function github(token) {
  const ask = async (path, body) => {
    const response = await fetch(`https://api.github.com/${path}`, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'glint-companion' },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  };
  const { data, errors } = await ask('graphql', { query: question });
  if (errors) console.error('GitHub left something out', errors.map(({ type, path }) => `${type} ${path}`).join(', '));
  if (!data?.viewer) throw new Error('GitHub left out the account');
  const { login, contributionsCollection, repositories } = data.viewer;
  const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  const builds = await Promise.allSettled((repositories?.nodes ?? []).filter(Boolean).map(async ({ nameWithOwner }) =>
    build(nameWithOwner, (await ask(`repos/${nameWithOwner}/actions/runs?per_page=20`)).workflow_runs)));
  const pull = state => ({ title, url, isDraft, reviewDecision, repository }) => ({
    repo: repository.name, title, url,
    state: state ?? (isDraft ? 'draft' : { APPROVED: 'approved', CHANGES_REQUESTED: 'changes' }[reviewDecision] ?? 'open'),
  });
  const nodes = found => (found?.nodes ?? []).filter(node => node?.url);
  return {
    login,
    days: (contributionsCollection?.contributionCalendar.weeks ?? []).flatMap(week => week.contributionDays).map(day => ({
      date: day.date, count: day.contributionCount, level: Math.max(0, levels.indexOf(day.contributionLevel)),
    })),
    builds: builds.map(({ value }) => value).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at)),
    pulls: [...nodes(data.reviews).map(pull('review')), ...nodes(data.mine).map(pull())],
  };
}

// The newest commit with builds. Several workflows can run for it, so one failure counts for all.
function build(name, runs) {
  const [newest] = runs;
  if (!newest) return null;
  const latest = new Map();  // Runs come newest first.
  for (const run of runs)
    if (run.head_sha === newest.head_sha && !latest.has(run.workflow_id)) latest.set(run.workflow_id, run);
  const all = [...latest.values()], bad = all.find(run => ['failure', 'timed_out', 'startup_failure', 'action_required'].includes(run.conclusion));
  const running = all.find(run => run.status !== 'completed');
  const shown = bad ?? running ?? all.find(run => run.conclusion === 'cancelled') ?? newest;
  return {
    repo: name.split('/')[1], title: newest.display_title, url: shown.html_url, at: newest.created_at,
    state: bad ? 'failure' : running ? 'running' : shown.conclusion === 'cancelled' ? 'cancelled' : 'success',
  };
}
