/**
 * @author [Pradeep]
 * @email [pradeep@promulgateinnovation.com]
 * @create date 2021-03-02 18:46:24
 * @modify date 2021-03-02 18:46:24
 * @desc [Helper functions for Team related task]
 */

const db = require('../models');
const fs = require('fs');
const AppError = require('../utils/appError');
const { socialMediaConnection, campaignDefinition } = require('../models');
const CampaignDefinition = db.campaignDefinition;
const Organization = db.organization;
const SocialMediaConnection = db.socialMediaConnection;
const CampaignContent = db.campaignContent;
const CampaignContentPost = db.campaignContentPost;


exports.checkPostBody = (req, res, next) => {
  next();
};

exports.createContentPost = async (postAt, campaignContentID, next) => {
  try {
    const postContent = await CampaignContentPost.create({
      campaignContentCampaignContentID: campaignContentID,
      postAt,
    });
    return postContent;
  } catch (err) {
    next(new AppError(err.message, 200));
  }
};

exports.createCampaignContent = async (req, res, next) => {
  const { campaignChannelId, description, url, postAt, tags, toEmail, subject, publishVideoAs  } = req.body;

  const content = {
    descritption: description,
    url,
    tags,
    campaignSelectionChannelCampaignSelectionId: campaignChannelId,
    toEmail,
    subject,
    publishVideoAs
  };
  try {
    const selection = await db.campaignSelectionChannel.findByPk(campaignChannelId, {
      include: [SocialMediaConnection, CampaignDefinition],
    });
    const connection = selection?.socialMediaConnection;
    if (['facebook', 'fb'].includes(connection?.name?.toLowerCase())) {
      if (connection.status !== 'Active' || !connection.isConfigured ||
          connection.organizationOrgId !== selection.campaignDefinition?.organizationOrgId) {
        return next(new AppError('Connect an active Facebook Page for this campaign', 400));
      }
      const format = publishVideoAs || (!url ? 'facebook_text' : '');
      if (!['facebook_text', 'facebook_link', 'facebook_photo'].includes(format) ||
          !Array.isArray(postAt) || !postAt.length ||
          postAt.some(value => !Number.isFinite(Date.parse(value)) || Date.parse(value) <= Date.now())) {
        return next(new AppError('Select a Facebook format and future schedule', 400));
      }
      if (format === 'facebook_text' && (!description?.trim() || url)) {
        return next(new AppError('Facebook text posts require a message and an empty URL field', 400));
      }
      if (format !== 'facebook_text') {
        let destination;
        try { destination = new URL(url); } catch {}
        if (destination?.protocol !== 'https:' || destination.username || destination.password) {
          return next(new AppError('Use a public HTTPS URL for the Facebook link or photo', 400));
        }
      }
      await db.sequelize.transaction(async transaction => {
        const saved = await CampaignContent.create({ ...content, publishVideoAs: format, url: url || '' }, { transaction });
        const posts = postAt.map(time => ({ campaignContentCampaignContentID: saved.campaignContentID, postAt: time }));
        await CampaignContentPost.bulkCreate(posts, { transaction });
      });
      return res.send({ status: 'success' });
    }
    const contents = await CampaignContent.create(content);

    let promises = [];
    postAt.forEach((currentPostAt) => {
      console.log(currentPostAt);
      promises.push(
        this.createContentPost(currentPostAt, contents.campaignContentID, next)
      );
    });
    Promise.all(promises).then((response) => {
      res.send({
        status: 'success',
        data: response,
      });
    });
  } catch (err) {
    next(new AppError(err.message, 200));
  }
};
