async function closeWorkspace(projects, { freeze, flush, save, close, resume }) {
  try {
    const prepared = await Promise.allSettled(projects.map((project) => freeze(project)));
    const failure = prepared.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    for (const project of projects) await flush(project);
    await save();
    for (const project of projects) await flush(project);
    await close();
  } catch (error) {
    await Promise.allSettled(projects.map((project) => resume(project)));
    throw error;
  }
}

module.exports = { closeWorkspace };
