async function closeWorkspace(projects, { freeze, flush, save, seal, validate, close, resume }) {
  try {
    const prepared = await Promise.allSettled(projects.map((project) => freeze(project)));
    const failure = prepared.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    for (const project of projects) await flush(project);
    await save();
    if (seal) {
      const sealed = await Promise.allSettled(projects.map((project) => seal(project)));
      const rejected = sealed.find((result) => result.status === 'rejected');
      if (rejected) throw rejected.reason;
      // This last validation and disposal start run in one main-process turn.
      for (let index = 0; index < projects.length; index++)
        validate(projects[index], sealed[index].value);
    } else {
      for (const project of projects) await flush(project);
    }
    await close();
  } catch (error) {
    await Promise.allSettled(projects.map((project) => resume(project)));
    throw error;
  }
}

module.exports = { closeWorkspace };
